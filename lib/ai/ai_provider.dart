import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;

import 'ai_diagnostics.dart';

const defaultAiBaseUrl = 'https://api.openuncensored.com/v1';
const defaultAiModel = 'deepseek-v4.1-flash-1017-uncensored';
const openRouterBaseUrl = 'https://openrouter.ai/api/v1';
const openRouterDefaultModel = 'openrouter/auto';

/// Local safeguards for one Book generation. HTTP cancellation does not refund
/// tokens already generated upstream.
class AiGenerationGuard {
  AiGenerationGuard({required this.maxTokens,
    this.maxReasoningChars = 2048,
    this.firstTextTimeout = const Duration(seconds: 45),
    this.totalTimeout = const Duration(minutes: 2),
  });

  final int maxTokens, maxReasoningChars;
  final Duration firstTextTimeout, totalTimeout;
  final _abort = Completer<void>();
  Future<void> get abortTrigger => _abort.future;
  Timer? _firstText, _deadline;
  int _reasoningChars = 0, _reasoningFragments = 0, _outputChars = 0;
  AiProviderException? failure;

  void start() {
    check();
    _firstText = Timer(firstTextTimeout, () => abort(
      'Le modèle ne produit aucun texte exploitable. Génération arrêtée.',
      kind: AiProviderErrorKind.timeout));
    _deadline = Timer(totalTimeout, () => abort(
      'Durée maximale atteinte. Génération arrêtée.',
      kind: AiProviderErrorKind.timeout));
  }

  void abort(String message, {AiProviderErrorKind kind = AiProviderErrorKind.provider}) {
    if (_abort.isCompleted) return;
    failure = AiProviderException(message, kind: kind);
    _abort.complete();
    close();
  }

  void check() {
    final error = failure;
    if (error != null) throw error;
  }

  void reasoning(String text) {
    check();
    if (text.isEmpty) return;
    _reasoningChars += text.length;
    _reasoningFragments++;
    if (_reasoningChars >= maxReasoningChars || _reasoningFragments >= 512) {
      abort('Le modèle raisonne trop sans produire le Livre. '
          'Génération arrêtée pour protéger vos crédits.');
      check();
    }
  }

  void content(String text) {
    check();
    if (text.trim().isNotEmpty) _firstText?.cancel();
    _outputChars += text.length;
    // Character limit is a local safeguard, not a billing estimate.
    if (_outputChars > maxTokens * 6) {
      abort('Limite locale de longueur atteinte.');
      check();
    }
  }

  void usage(int? tokens) {
    check();
    if (tokens != null && tokens > maxTokens) {
      abort('Le fournisseur a dépassé le budget de sortie demandé.');
      check();
    }
  }

  void close() {
    _firstText?.cancel();
    _deadline?.cancel();
  }
}

/// A transport-independent configuration. It must never be logged or included
/// in exception messages because it contains the user's private API key.
class AiConfiguration {
  const AiConfiguration({
    required this.baseUrl,
    required this.model,
    required this.apiKey,
    this.reasoningEffort,
    this.responseTimeout,
    this.generationGuard,
    this.responseSchema,
  });

  final String baseUrl;
  final String model;
  final String apiKey;
  /// Optional reasoning request, translated for known provider contracts.
  final String? reasoningEffort;
  /// Optional task-specific header/body or stream-idle deadline.
  final Duration? responseTimeout;
  final AiGenerationGuard? generationGuard;
  final Map<String, Object?>? responseSchema;

  AiConfiguration withReasoning(String? effort) => AiConfiguration(
    baseUrl: baseUrl, model: model, apiKey: apiKey, reasoningEffort: effort,
    responseTimeout: responseTimeout, generationGuard: generationGuard,
    responseSchema: responseSchema,
  );

  AiConfiguration withResponseTimeout(Duration timeout) => AiConfiguration(
    baseUrl: baseUrl, model: model, apiKey: apiKey,
    reasoningEffort: reasoningEffort, responseTimeout: timeout,
    generationGuard: generationGuard, responseSchema: responseSchema,
  );

  AiConfiguration withGenerationGuard(AiGenerationGuard guard,
      {Map<String, Object?>? schema}) => AiConfiguration(
    baseUrl: baseUrl, model: model, apiKey: apiKey,
    reasoningEffort: reasoningEffort, responseTimeout: responseTimeout,
    generationGuard: guard, responseSchema: schema,
  );
}

/// A named, locally stored connection. Each profile owns its API key.
enum AiProviderKind { chatGpt, customAi }

/// Declared provider capability; never inferred from a model name.
enum AiNsfwCompatibility { supported, unsupported, unknown }

/// Explicit declaration for this *profile/model*, not its API provider.
enum AiToolCallingCompatibility { supported, unsupported, unknown }

class AiProfile {
  const AiProfile({
    required this.id,
    required this.name,
    required this.baseUrl,
    required this.model,
    required this.apiKey,
    this.kind = AiProviderKind.customAi,
    this.nsfwCompatibility = AiNsfwCompatibility.unknown,
    this.toolCallingCompatibility = AiToolCallingCompatibility.unknown,
  });

  final AiProviderKind kind;
  final AiNsfwCompatibility nsfwCompatibility;
  final AiToolCallingCompatibility toolCallingCompatibility;
  final String id;
  final String name;
  final String baseUrl;
  final String model;
  final String apiKey;

  AiConfiguration get configuration => AiConfiguration(
        baseUrl: baseUrl,
        model: model,
        apiKey: apiKey,
      );

  AiProfile copyWith({
    AiProviderKind? kind,
    AiNsfwCompatibility? nsfwCompatibility,
    AiToolCallingCompatibility? toolCallingCompatibility,
    String? name,
    String? baseUrl,
    String? model,
    String? apiKey,
  }) => AiProfile(
        kind: kind ?? this.kind,
        nsfwCompatibility: nsfwCompatibility ?? this.nsfwCompatibility,
        toolCallingCompatibility: toolCallingCompatibility ?? this.toolCallingCompatibility,
        id: id,
        name: name ?? this.name,
        baseUrl: baseUrl ?? this.baseUrl,
        model: model ?? this.model,
        apiKey: apiKey ?? this.apiKey,
      );
}

/// The selected profile ID and all credentials are committed atomically.
/// The production store persists this entire state in encrypted Android storage.
class AiProfilesState {
  const AiProfilesState({required this.profiles, required this.selectedId});

  final List<AiProfile> profiles;
  final String selectedId;
}

abstract interface class AiProfileStore {
  Future<AiProfilesState?> read();
  Future<void> write(AiProfilesState state);
}

class AiMessage {
  const AiMessage({required this.role, required this.content});
  final String role;
  final String content;
}

class AiModel {
  const AiModel(this.id);
  final String id;
}

/// The future RP layer depends on this contract, not on OpenUncensored or HTTP.
abstract interface class AiChatProvider {
  Future<List<AiModel>> listModels(AiConfiguration configuration);
  Future<String> complete(
    AiConfiguration configuration, {
    required List<AiMessage> messages,
    int maxTokens,
  });
}


/// Optional native JSON-schema transport, selected only for known support.
abstract interface class AiStructuredJsonProvider {
  bool supportsStructuredJson(AiConfiguration configuration);
  Future<String> completeJson(AiConfiguration configuration, {
    required List<AiMessage> messages,
    required Map<String, Object?> schema,
    required int maxTokens,
  });
}

class AiStreamChunk {
  const AiStreamChunk({
    this.text = '',
    this.promptTokens,
    this.completionTokens,
  });

  final String text;
  final int? promptTokens;
  final int? completionTokens;
}

/// Optional capability: providers without streaming can still use complete().
abstract interface class AiStreamingChatProvider {
  Stream<AiStreamChunk> streamChat(
    AiConfiguration configuration, {
    required List<AiMessage> messages,
    int maxTokens,
  });
}

/// Native Chat Completions tool protocol. Results never become narrative text.
class AiToolDefinition {
  const AiToolDefinition(this.name, this.description, this.parameters);
  final String name;
  final String description;
  final Map<String, dynamic> parameters;
  Map<String, dynamic> toJson() => {
    'type': 'function',
    'function': {
      'name': name, 'description': description, 'parameters': parameters,
    },
  };
}

class AiToolInvocation {
  const AiToolInvocation({
    required this.id, required this.name, required this.arguments,
  });
  final String id;
  final String name;
  final String arguments;

  Map<String, dynamic> toJson() => {
    'id': id, 'type': 'function',
    'function': {'name': name, 'arguments': arguments},
  };
}

class AiToolMessage {
  const AiToolMessage({
    required this.role, this.content = '', this.calls = const [],
    this.toolCallId,
  });
  final String role;
  final String content;
  final List<AiToolInvocation> calls;
  final String? toolCallId;

  Map<String, dynamic> toJson() {
    if (role == 'tool') {
      if (toolCallId == null) throw const FormatException('Tool ID missing.');
      return {'role': 'tool', 'tool_call_id': toolCallId, 'content': content};
    }
    if (calls.isNotEmpty) {
      if (role != 'assistant') throw const FormatException('Invalid tool role.');
      return {'role': role, 'content': content.isEmpty ? null : content,
        'tool_calls': calls.map((call) => call.toJson()).toList()};
    }
    if (!{'system', 'user', 'assistant'}.contains(role)) {
      throw const FormatException('Invalid role.');
    }
    return {'role': role, 'content': content};
  }
}

class AiToolStreamChunk {
  const AiToolStreamChunk({
    this.text = '', this.callIndex, this.callId,
    this.callName, this.argumentsDelta, this.finishReason,
    this.promptTokens, this.completionTokens,
  });
  final String text;
  final int? callIndex;
  final String? callId;
  final String? callName;
  final String? argumentsDelta;
  final String? finishReason;
  final int? promptTokens;
  final int? completionTokens;
}

/// Implemented only by transports supporting native streamed Chat Completions.
abstract interface class AiToolCallingChatProvider {
  Stream<AiToolStreamChunk> streamToolChat(
    AiConfiguration configuration, {
    required List<AiToolMessage> messages,
    required List<AiToolDefinition> tools,
    int maxTokens,
  });
}

class _StructuredOutputUnsupported implements Exception {
  const _StructuredOutputUnsupported();
}

bool _structuredOutputUnsupported(List<int> bytes) {
  try {
    final error = (jsonDecode(utf8.decode(bytes)) as Map)['error'] as Map;
    final param = error['param'];
    return param is String && param.startsWith('response_format') &&
        const {'unsupported_value', 'unsupported_parameter',
          'invalid_parameter', 'invalid_value'}.contains(error['code']);
  } catch (_) {
    return false;
  }
}

class AiToolsUnsupportedException extends AiProviderException {
  const AiToolsUnsupportedException()
      : super('Ce modèle refuse les paramètres de Tool Calling.');
}

enum AiProviderErrorKind { network, timeout, access, credits, rateLimit, refused, provider }

extension AiProviderErrorDescription on AiProviderErrorKind {
  String get label => switch (this) {
    AiProviderErrorKind.network => 'Connexion réseau',
    AiProviderErrorKind.timeout => 'Délai d’attente',
    AiProviderErrorKind.access => 'Accès au fournisseur',
    AiProviderErrorKind.credits => 'Crédits insuffisants',
    AiProviderErrorKind.rateLimit => 'Limite de débit',
    AiProviderErrorKind.refused => 'Demande refusée',
    AiProviderErrorKind.provider => 'Erreur du fournisseur',
  };
}

class AiProviderException implements Exception {
  const AiProviderException(this.userMessage, {
    this.kind = AiProviderErrorKind.provider,
  });

  final String userMessage;
  final AiProviderErrorKind kind;

  @override
  String toString() => userMessage;
}

/// A refusal is explicit only when the server sends a structured policy code.
/// Neither HTTP 403, network timeouts, nor the user's words prove moderation.
bool _isExplicitRefusal(Object? payload) {
  if (payload is! Map || payload['error'] is! Map) return false;
  final error = payload['error'] as Map;
  const codes = {
    'content_filter', 'content_policy_violation', 'policy_violation',
    'safety_violation', 'content_blocked', 'moderation_block',
  };
  return codes.contains(error['code']?.toString().toLowerCase()) ||
      codes.contains(error['type']?.toString().toLowerCase());
}

bool _isExplicitRefusalBody(List<int> bytes) {
  try {
    return bytes.isNotEmpty &&
        _isExplicitRefusal(jsonDecode(utf8.decode(bytes)));
  } catch (_) {
    return false;
  }
}

/// User-facing errors never contain upstream response bodies or credentials.
AiProviderException _httpFailure(int status, List<int> body) {
  // Read machine-readable error codes only. Never expose upstream messages.
  String? code;
  try {
    final decoded = jsonDecode(utf8.decode(body));
    if (decoded is Map && decoded['error'] is Map) {
      final err = decoded['error'] as Map;
      final raw = err['code'] ?? err['type'];
      if (raw is String &&
          RegExp(r'^[a-z0-9_]{1,64}$').hasMatch(raw)) {
        code = raw;
      }
    }
  } catch (_) {
    // HTTP status remains authoritative.
  }
  if (code == 'insufficient_quota' ||
      code == 'credit_balance_exhausted' ||
      code == 'billing_hard_limit_reached' ||
      code == 'account_quota_exceeded' ||
      code == 'organization_spend_limit_exceeded' ||
      code == 'project_spend_limit_exceeded' ||
      code == 'organization_usage_limit_exceeded') {
    return const AiProviderException(
      'Crédits ou quota API insuffisants. Vérifiez la facturation '
      'de votre projet sur platform.openai.com.',
      kind: AiProviderErrorKind.credits,
    );
  }
  if (code == 'organization_verification_required') {
    return const AiProviderException(
      'La vérification de votre organisation API est requise '
      'pour utiliser ce modèle.',
      kind: AiProviderErrorKind.access,
    );
  }
  if (_isExplicitRefusalBody(body)) {
    return const AiProviderException(
      'Le fournisseur a explicitement refusé la demande.',
      kind: AiProviderErrorKind.refused,
    );
  }
  switch (status) {
    case 401:
      return const AiProviderException(
        'Clé API refusée (HTTP 401). Vérifiez votre clé.',
        kind: AiProviderErrorKind.access,
      );
    case 403:
      return const AiProviderException(
        'Accès refusé (HTTP 403). Vérifiez les permissions du compte ou du modèle.',
        kind: AiProviderErrorKind.access,
      );
    case 402:
      return const AiProviderException(
        'Crédits insuffisants chez le fournisseur.',
        kind: AiProviderErrorKind.credits,
      );
    case 404:
      return const AiProviderException(
        'Modèle ou point d’accès introuvable (HTTP 404).',
        kind: AiProviderErrorKind.access,
      );
    case 408:
    case 504:
      return const AiProviderException(
        'Le fournisseur a signalé un délai dépassé (HTTP 408/504).',
        kind: AiProviderErrorKind.timeout,
      );
    case 429:
      return const AiProviderException(
        'Limite de débit atteinte (HTTP 429). Réessayez plus tard.',
        kind: AiProviderErrorKind.rateLimit,
      );
    case 451:
      return const AiProviderException(
        'Demande refusée par le fournisseur (HTTP 451).',
        kind: AiProviderErrorKind.refused,
      );
    default:
      return AiProviderException(
        'Le fournisseur IA a retourné une erreur HTTP $status.',
      );
  }
}

AiProviderException _streamFailure(Map<String, dynamic> payload) {
  final error = payload['error'];
  final code = error is Map ? error['code'] : null;
  final status = code is int ? code : int.tryParse('$code');
  if (status != null && status >= 400 && status <= 599) {
    return _httpFailure(status, utf8.encode(jsonEncode(payload)));
  }
  return AiProviderException(
    'Le fournisseur a interrompu la génération.',
    kind: _isExplicitRefusal(payload)
        ? AiProviderErrorKind.refused : AiProviderErrorKind.provider,
  );
}

/// Accept only TLS endpoints; never send a bearer token over HTTP.
String validatedAiBaseUrl(String value) {
  final normalized = value.trim().replaceFirst(RegExp(r'/+$'), '');
  final uri = Uri.tryParse(normalized);
  if (uri == null ||
      uri.scheme != 'https' ||
      uri.host.isEmpty ||
      uri.userInfo.isNotEmpty ||
      uri.hasQuery ||
      uri.hasFragment) {
    throw const AiProviderException(
      'Indiquez une URL HTTPS valide, sans paramètres ni identifiants.',
    );
  }
  return normalized;
}

String validatedAiModel(String value) {
  final model = value.trim();
  if (model.isEmpty || model.length > 160 || model.contains(RegExp(r'[\r\n]'))) {
    throw const AiProviderException('Indiquez un identifiant de modèle valide.');
  }
  return model;
}

class OpenAiCompatibleChatProvider implements AiChatProvider, AiStreamingChatProvider, AiToolCallingChatProvider, AiStructuredJsonProvider {
  OpenAiCompatibleChatProvider({http.Client? client, this.diagnostics})
      : _client = client ?? http.Client();

  final http.Client _client;
  final AiExchangeRecorder? diagnostics;

  Map<String, Object?> _reasoningParameters(AiConfiguration config) {
    final effort = config.reasoningEffort;
    if (effort == null) return const {};
    final host = Uri.parse(config.baseUrl).host;
    if (host == 'openrouter.ai') {
      return {'reasoning': effort == 'none' ? {'enabled': false} : {'effort': effort}};
    }
    // OpenUncensored documents reasoning_effort for Chat Completions.
    // Request it for Book generation; upstream support is not guaranteed,
    // so the local guard still observes reasoning and aborts a runaway stream.
    if (host == 'api.openuncensored.com' && config.generationGuard != null) {
      return {'reasoning_effort': effort};
    }
    return const {};
  }

  Future<dynamic> _request(
    AiConfiguration configuration,
    String path, {
    Object? payload,
    bool structuredOutput = false,
  }) async {
    if (configuration.apiKey.trim().isEmpty) {
      throw const AiProviderException('Renseignez votre clé API avant de continuer.');
    }
    final base = validatedAiBaseUrl(configuration.baseUrl);
    final endpoint = Uri.parse('$base/$path');
    final request = http.Request(payload == null ? 'GET' : 'POST', endpoint)
      ..followRedirects = false
      ..headers['Authorization'] = 'Bearer ${configuration.apiKey.trim()}'
      ..headers['Accept'] = 'application/json';
    if (payload != null) {
      request.headers['Content-Type'] = 'application/json';
      request.body = jsonEncode(payload);
    }

    final AiExchange? exchange = payload == null ? null :
        (diagnostics ?? AiExchangeRecorder()).begin(
      provider: 'openai-compatible',
      method: request.method,
      url: request.url.toString(),
      requestBody: request.body,
      secret: configuration.apiKey.trim(),
      accept: request.headers['Accept'] ?? 'application/json',
    );
    http.Response response;
    try {
      final streamed = await _client.send(request).timeout(
        configuration.responseTimeout ?? const Duration(seconds: 25));
      exchange?.statusCode = streamed.statusCode;
      response = await http.Response.fromStream(streamed).timeout(
        configuration.responseTimeout ?? const Duration(seconds: 65),
      );
      exchange?.addRawResponse(response.bodyBytes);
    } on TimeoutException {
      throw AiProviderException(
        'Aucune réponse du fournisseur sous ${(configuration.responseTimeout ?? const Duration(seconds: 25)).inSeconds} s. Vérifiez le réseau ou réessayez.',
        kind: AiProviderErrorKind.timeout,
      );
    } catch (_) {
      // Never surface HTTP exception bodies, URLs or Authorization headers.
      throw const AiProviderException(
        'Connexion au fournisseur impossible. Vérifiez le réseau et l’URL.',
        kind: AiProviderErrorKind.network,
      );
    }

    if (response.statusCode != 200) {
      if (structuredOutput && response.statusCode == 400 &&
          _structuredOutputUnsupported(response.bodyBytes)) {
        throw const _StructuredOutputUnsupported();
      }
      throw _httpFailure(response.statusCode, response.bodyBytes);
    }
    if (response.bodyBytes.length > 2 * 1024 * 1024) {
      throw const AiProviderException('Réponse du fournisseur trop volumineuse.');
    }
    try {
      final body = utf8.decode(response.bodyBytes);
      // Some compatible gateways return SSE even for stream: false. Normalize
      // that response locally rather than exposing the protocol to the story.
      if (path == 'chat/completions' &&
          ((response.headers['content-type'] ?? '').contains('text/event-stream') ||
              body.trimLeft().startsWith('data:') ||
              body.trimLeft().startsWith(':'))) {
        return _decodeUnexpectedSse(body);
      }
      return jsonDecode(body);
    } on AiProviderException {
      rethrow;
    } catch (_) {
      throw const AiProviderException('Réponse JSON invalide du fournisseur IA.');
    }
  }

  // OpenRouter sends a usage-only chunk before [DONE] and can report errors
  // inside HTTP 200 responses. Never return an incomplete narrative as success.
  static Map<String, dynamic> _decodeUnexpectedSse(String body) {
    final text = StringBuffer();
    String? finishReason;
    var done = false;
    for (final line in const LineSplitter().convert(body)) {
      if (!line.startsWith('data:')) continue;
      final data = line.substring(5).trim();
      if (data.isEmpty) continue;
      if (data == '[DONE]') {
        done = true;
        break;
      }
      final parsed = jsonDecode(data);
      if (parsed is! Map<String, dynamic>) {
        throw const AiProviderException('Flux IA mal formé.');
      }
      if (parsed['error'] != null) {
        throw _streamFailure(parsed);
      }
      final choices = parsed['choices'];
      if (choices is! List || choices.isEmpty) continue;
      final choice = choices.first;
      if (choice is! Map<String, dynamic>) continue;
      if (choice['finish_reason'] is String) {
        finishReason = choice['finish_reason'] as String;
      }
      final delta = choice['delta'];
      if (delta is Map && delta['content'] is String) {
        text.write(delta['content']);
        if (text.length > 131072) {
          throw const AiProviderException('Réponse du modèle trop longue.');
        }
      }
    }
    if (!done) {
      throw const AiProviderException('Flux IA interrompu avant sa fin.');
    }
    _validateFinishReason(finishReason);
    return {
      'choices': [
        {'message': {'content': text.toString()}, 'finish_reason': finishReason},
      ],
    };
  }

  static void _validateFinishReason(String? reason) {
    if (reason == 'content_filter') {
      throw const AiProviderException(
        'Le fournisseur a filtré la réponse (content_filter).',
        kind: AiProviderErrorKind.refused,
      );
    }
    if (reason == 'length') {
      throw const AiProviderException(
        'La réponse du modèle a été tronquée par sa limite de sortie.',
      );
    }
    if (reason == 'error') {
      throw const AiProviderException('Le fournisseur a interrompu la génération.');
    }
  }

  @override
  Future<List<AiModel>> listModels(AiConfiguration configuration) async {
    final result = await _request(configuration, 'models');
    if (result is! Map<String, dynamic> || result['data'] is! List) {
      throw const AiProviderException('Catalogue de modèles invalide.');
    }
    final ids = <String>{};
    for (final item in result['data'] as List) {
      if (item is Map<String, dynamic> &&
          item['id'] is String &&
          item['available'] != false &&
          (item['modality'] == null || item['modality'] == 'text')) {
        final architecture = item['architecture'];
        final outputs = architecture is Map ? architecture['output_modalities'] : null;
        if (outputs is List && !outputs.contains('text')) continue;
        final id = item['id'] as String;
        if (id.isNotEmpty) ids.add(id);
      }
    }
    return (ids.toList()..sort()).map(AiModel.new).toList();
  }

  @override
  bool supportsStructuredJson(AiConfiguration configuration) {
    final model = configuration.model.trim();
    return Uri.tryParse(configuration.baseUrl)?.host == 'api.openai.com' &&
        (model == 'gpt-4o' || model == 'gpt-4o-mini' ||
         model.startsWith('gpt-4.1'));
  }

  @override
  Future<String> completeJson(AiConfiguration configuration, {
    required List<AiMessage> messages,
    required Map<String, Object?> schema,
    required int maxTokens,
  }) async {
    if (!supportsStructuredJson(configuration)) {
      return complete(configuration, messages: messages, maxTokens: maxTokens);
    }
    try {
      return await _complete(configuration, messages: messages,
          maxTokens: maxTokens, schema: schema);
    } on _StructuredOutputUnsupported {
      return complete(configuration, messages: messages, maxTokens: maxTokens);
    }
  }

  @override
  Future<String> complete(AiConfiguration configuration, {
    required List<AiMessage> messages,
    int maxTokens = 64,
  }) => _complete(configuration, messages: messages, maxTokens: maxTokens);

  Future<String> _complete(AiConfiguration configuration, {
    required List<AiMessage> messages,
    required int maxTokens,
    Map<String, Object?>? schema,
  }) async {
    validatedAiModel(configuration.model);
    if (messages.isEmpty ||
        messages.any((message) =>
            !{'system', 'user', 'assistant'}.contains(message.role) ||
            message.content.trim().isEmpty)) {
      throw const AiProviderException('Messages de chat invalides.');
    }
    if (maxTokens < 1 || maxTokens > 32768) {
      throw const AiProviderException('Limite de tokens invalide.');
    }
    final response = await _request(configuration, 'chat/completions',
      structuredOutput: schema != null, payload: {
      'model': configuration.model.trim(),
      'stream': false,
      'max_tokens': maxTokens,
      ..._reasoningParameters(configuration),
      if (schema != null) 'response_format': {
        'type': 'json_schema',
        'json_schema': {'name': 'domolia_book', 'strict': true, 'schema': schema},
      },
      'messages': [
        for (final message in messages)
          {'role': message.role, 'content': message.content},
      ],
    });
    if (response is! Map<String, dynamic> ||
        response['choices'] is! List ||
        (response['choices'] as List).isEmpty) {
      throw const AiProviderException('Réponse de chat vide ou invalide.');
    }
    final choice = (response['choices'] as List).first;
    if (choice is! Map<String, dynamic> ||
        choice['message'] is! Map<String, dynamic> ||
        (choice['message'] as Map<String, dynamic>)['content'] is! String) {
      throw const AiProviderException('Réponse de chat invalide.');
    }
    _validateFinishReason(choice['finish_reason'] is String
        ? choice['finish_reason'] as String : null);
    final content = ((choice['message'] as Map<String, dynamic>)['content'] as String).trim();
    if (content.isEmpty) {
      throw const AiProviderException('Le modèle a retourné une réponse vide.');
    }
    return content;
  }
  /// OpenUncensored/OpenAI-compatible chat streaming over SSE. Cancelling
  /// a Dart subscription cancels this request, not the shared HTTP client.
  @override
  Stream<AiStreamChunk> streamChat(
    AiConfiguration configuration, {
    required List<AiMessage> messages,
    int maxTokens = 1200,
  }) async* {
    if (configuration.apiKey.trim().isEmpty) {
      throw const AiProviderException('Enregistrez une clé API avant de discuter.');
    }
    validatedAiModel(configuration.model);
    if (messages.isEmpty ||
        messages.any((entry) =>
            !{'system', 'user', 'assistant'}.contains(entry.role) ||
            entry.content.trim().isEmpty) ||
        maxTokens < 1 ||
        maxTokens > 32768) {
      throw const AiProviderException('Requête de discussion invalide.');
    }

    final base = validatedAiBaseUrl(configuration.baseUrl);
    final guard = configuration.generationGuard;
    guard?.check();
    final request = http.AbortableRequest('POST', Uri.parse('$base/chat/completions'),
        abortTrigger: guard?.abortTrigger)
      ..followRedirects = false
      ..headers['Authorization'] = 'Bearer ${configuration.apiKey.trim()}'
      ..headers['Accept'] = 'text/event-stream'
      ..headers['Content-Type'] = 'application/json'
      ..body = jsonEncode({
        'model': configuration.model.trim(),
        'stream': true,
        'stream_options': {'include_usage': true},
        'max_tokens': maxTokens,
        ..._reasoningParameters(configuration),
        if (configuration.responseSchema != null) 'response_format': {
          'type': 'json_schema',
          'json_schema': {'name': 'domolia_book', 'strict': true,
            'schema': configuration.responseSchema},
        },
        'messages': [
          for (final item in messages)
            {'role': item.role, 'content': item.content},
        ],
      });

    final exchange = (diagnostics ?? AiExchangeRecorder()).begin(
      provider: 'openai-compatible',
      method: request.method,
      url: request.url.toString(),
      requestBody: request.body,
      secret: configuration.apiKey.trim(),
      accept: request.headers['Accept'] ?? 'text/event-stream',
    );
    http.StreamedResponse response;
    try {
      response = await _client.send(request).timeout(
        configuration.responseTimeout ?? const Duration(seconds: 25),
      );
      exchange.statusCode = response.statusCode;
      guard?.check();
    } on AiProviderException {
      rethrow;
    } on TimeoutException {
      guard?.check();
      throw AiProviderException(
        'Aucune réponse du fournisseur sous ${(configuration.responseTimeout ?? const Duration(seconds: 25)).inSeconds} s. Vérifiez le réseau ou réessayez.',
        kind: AiProviderErrorKind.timeout,
      );
    } catch (_) {
      guard?.check();
      throw const AiProviderException(
        'Connexion au fournisseur impossible. Vérifiez le réseau et l’URL.',
        kind: AiProviderErrorKind.network,
      );
    }

    if (response.statusCode != 200) {
      final body = <int>[];
      try {
        await for (final bytes in response.stream.timeout(
            const Duration(seconds: 8))) {
          exchange.addRawResponse(bytes);
          if (body.length < 16384) {
            body.addAll(bytes.take(16384 - body.length));
          }
          if (body.length >= 16384) break;
        }
      } catch (_) {
        // The HTTP status remains authoritative.
      }
      throw _httpFailure(response.statusCode, body);
    }

    var done = false;
    String? finishReason;
    var receivedText = 0;
    var totalBytes = 0;
    try {
      await for (final line in response.stream
          .map((bytes) {
            totalBytes += bytes.length;
            if (totalBytes > 2 * 1024 * 1024) {
              throw const AiProviderException('Flux IA trop volumineux.');
            }
            exchange.addRawResponse(bytes);
            return bytes;
          })
          .transform(utf8.decoder)
          .transform(const LineSplitter())
          .timeout(configuration.responseTimeout ?? const Duration(seconds: 75))) {
        guard?.check();
        if (!line.startsWith('data:')) continue;
        final data = line.substring(5).trim();
        if (data == '[DONE]') {
          done = true;
          break;
        }
        if (data.isEmpty || done) continue;
        if (data.length > 131072) {
          throw const AiProviderException('Flux du fournisseur trop volumineux.');
        }
        dynamic parsed;
        try {
          parsed = jsonDecode(data);
        } catch (_) {
          throw const AiProviderException('Flux IA mal formé.');
        }
        if (parsed is! Map<String, dynamic>) {
          throw const AiProviderException('Flux IA mal formé.');
        }
        if (parsed['error'] != null) {
          // HTTP 200 may still contain a structured upstream error.
          throw _streamFailure(parsed);
        }
        final usage = parsed['usage'];
        if (usage is Map<String, dynamic>) {
          guard?.usage(usage['completion_tokens'] is int
              ? usage['completion_tokens'] as int : null);
          yield AiStreamChunk(
            promptTokens: usage['prompt_tokens'] is int
                ? usage['prompt_tokens'] as int : null,
            completionTokens: usage['completion_tokens'] is int
                ? usage['completion_tokens'] as int : null,
          );
        }
        final choices = parsed['choices'];
        if (choices is! List || choices.isEmpty) continue;
        final first = choices.first;
        if (first is! Map<String, dynamic>) continue;
        if (first['finish_reason'] is String) {
          finishReason = first['finish_reason'] as String;
        }
        final delta = first['delta'];
        if (delta is! Map<String, dynamic>) continue;
        final reasoning = delta['reasoning'] ?? delta['reasoning_content'];
        if (reasoning is String) guard?.reasoning(reasoning);
        final details = delta['reasoning_details'];
        if (reasoning is! String && details is List) {
          for (final item in details) {
            if (item is Map && item['text'] is String) {
              guard?.reasoning(item['text'] as String);
            }
          }
        }
        final text = delta['content'];
        if (text is String && text.isNotEmpty) {
          guard?.content(text);
          receivedText += text.length;
          if (receivedText > 131072) {
            throw const AiProviderException('Réponse du modèle trop longue.');
          }
          yield AiStreamChunk(text: text);
        }
      }
      guard?.check();
      if (!done) {
        throw const AiProviderException(
          'Le flux IA s’est interrompu avant la fin de la réponse.',
        );
      }
      _validateFinishReason(finishReason);
      if (receivedText == 0) {
        throw const AiProviderException('Le modèle a retourné une réponse vide.');
      }
    } on AiProviderException {
      rethrow;
    } on TimeoutException {
      guard?.check();
      throw AiProviderException(
        'Le flux IA ne répond plus depuis ${(configuration.responseTimeout ?? const Duration(seconds: 75)).inSeconds} s.',
        kind: AiProviderErrorKind.timeout,
      );
    } catch (_) {
      guard?.check();
      throw const AiProviderException(
        'Connexion interrompue pendant la génération. Réessayez.',
        kind: AiProviderErrorKind.network,
      );
    }
  }

  /// Tool deltas are technical fragments. Only the orchestrator can validate
  /// and execute a fully received function call after a complete SSE stream.
  @override
  Stream<AiToolStreamChunk> streamToolChat(
    AiConfiguration configuration, {
    required List<AiToolMessage> messages,
    required List<AiToolDefinition> tools,
    int maxTokens = 2400,
  }) async* {
    validatedAiModel(configuration.model);
    if (configuration.apiKey.trim().isEmpty) {
      throw const AiProviderException('Renseignez une clé API.');
    }
    if (messages.isEmpty || maxTokens < 1 || maxTokens > 32768 ||
        tools.length > 8) {
      throw const AiProviderException('Requête Tool Calling invalide.');
    }
    final base = validatedAiBaseUrl(configuration.baseUrl);
    final request = http.Request('POST', Uri.parse('$base/chat/completions'))
      ..followRedirects = false
      ..headers['Authorization'] = 'Bearer ${configuration.apiKey.trim()}'
      ..headers['Accept'] = 'text/event-stream'
      ..headers['Content-Type'] = 'application/json'
      ..body = jsonEncode({
        'model': configuration.model.trim(),
        'stream': true,
        'stream_options': {'include_usage': true},
        'max_tokens': maxTokens,
        'messages': [for (final item in messages) item.toJson()],
        if (tools.isNotEmpty) 'tools': [
          for (final item in tools) item.toJson(),
        ],
        if (tools.isNotEmpty) 'tool_choice': 'auto',
      });
    final exchange = (diagnostics ?? AiExchangeRecorder()).begin(
      provider: 'openai-compatible', method: request.method,
      url: request.url.toString(), requestBody: request.body,
      secret: configuration.apiKey.trim(),
      accept: request.headers['Accept'] ?? 'text/event-stream',
    );
    http.StreamedResponse response;
    try {
      response = await _client.send(request).timeout(const Duration(seconds: 25));
      exchange.statusCode = response.statusCode;
    } on TimeoutException {
      throw const AiProviderException(
        'Aucune réponse du fournisseur sous 25 s. Vérifiez le réseau ou réessayez.',
        kind: AiProviderErrorKind.timeout,
      );
    } catch (_) {
      throw const AiProviderException(
        'Connexion au fournisseur impossible. Vérifiez le réseau et l’URL.',
        kind: AiProviderErrorKind.network,
      );
    }
    if (response.statusCode != 200) {
      // Inspect only the error classification. Never expose the upstream body.
      final body = <int>[];
      try {
        await for (final bytes in response.stream.timeout(
            const Duration(seconds: 8))) {
          exchange.addRawResponse(bytes);
          if (body.length < 16384) {
            body.addAll(bytes.take(16384 - body.length));
          }
          if (body.length >= 16384) break;
        }
      } catch (_) { /* The status is still authoritative. */ }
      if (tools.isNotEmpty &&
          (response.statusCode == 400 || response.statusCode == 422)) {
        try {
          final parsed = jsonDecode(utf8.decode(body));
          final error = parsed is Map ? parsed['error'] : null;
          if (error is Map) {
            final param = error['param']?.toString().toLowerCase() ?? '';
            final code = error['code']?.toString().toLowerCase() ?? '';
            final message = error['message']?.toString().toLowerCase() ?? '';
            if (param == 'tools' || param == 'tool_choice' ||
                code.contains('unsupported_tool') ||
                message.contains('tool calling is not supported') ||
                message.contains('tools are not supported') ||
                message.contains('tool_choice is not supported')) {
              throw const AiToolsUnsupportedException();
            }
          }
        } on AiToolsUnsupportedException {
          rethrow;
        } catch (_) { /* Not an explicit incompatibility. */ }
      }
      throw _httpFailure(response.statusCode, body);
    }

    var done = false;
    String? finishReason;
    var totalBytes = 0;
    try {
      await for (final line in response.stream
        .map((bytes) {
          exchange.addRawResponse(bytes);
          totalBytes += bytes.length;
          if (totalBytes > 2 * 1024 * 1024) {
            throw const AiProviderException('Flux IA trop volumineux.');
          }
          return bytes;
        })
        .transform(utf8.decoder)
        .transform(const LineSplitter())
        .timeout(const Duration(seconds: 75))) {
      if (!line.startsWith('data:')) continue;
      final data = line.substring(5).trim();
      if (data == '[DONE]') { done = true; break; }
      if (done || data.isEmpty) continue;
      if (data.length > 131072) {
        throw const AiProviderException('Événement IA trop volumineux.');
      }
      dynamic parsed;
      try { parsed = jsonDecode(data); }
      catch (_) { throw const AiProviderException('Flux IA mal formé.'); }
      if (parsed is! Map<String, dynamic>) {
        throw const AiProviderException('Flux IA mal formé.');
      }
      if (parsed['error'] != null) {
        throw _streamFailure(parsed);
      }
      final usage = parsed['usage'];
      if (usage is Map<String, dynamic>) {
        yield AiToolStreamChunk(
          promptTokens: usage['prompt_tokens'] is int
              ? usage['prompt_tokens'] as int : null,
          completionTokens: usage['completion_tokens'] is int
              ? usage['completion_tokens'] as int : null,
        );
      }
      final choices = parsed['choices'];
      if (choices is! List || choices.isEmpty) continue;
      final choice = choices.first;
      if (choice is! Map<String, dynamic>) continue;
      if (choice['finish_reason'] is String) {
        finishReason = choice['finish_reason'] as String;
        yield AiToolStreamChunk(finishReason: finishReason);
      }
      final delta = choice['delta'];
      if (delta is! Map<String, dynamic>) continue;
      if (delta['content'] is String) {
        yield AiToolStreamChunk(text: delta['content'] as String);
      }
      final calls = delta['tool_calls'];
      if (calls is! List) continue;
      for (final item in calls) {
        if (item is! Map<String, dynamic> || item['index'] is! int) {
          throw const AiProviderException('Fragment de fonction invalide.');
        }
        final function = item['function'];
        yield AiToolStreamChunk(
          callIndex: item['index'] as int,
          callId: item['id'] is String ? item['id'] as String : null,
          callName: function is Map && function['name'] is String
              ? function['name'] as String : null,
          argumentsDelta: function is Map && function['arguments'] is String
              ? function['arguments'] as String : null,
        );
      }
    }
      if (!done) {
        throw const AiProviderException('Flux IA incomplet : outils non exécutés.');
      }
      _validateFinishReason(finishReason);
    } on AiProviderException {
      rethrow;
    } on TimeoutException {
      throw const AiProviderException(
        'Le flux IA ne répond plus depuis 75 s.',
        kind: AiProviderErrorKind.timeout,
      );
    } catch (_) {
      throw const AiProviderException(
        'Connexion interrompue pendant la génération. Réessayez.',
        kind: AiProviderErrorKind.network,
      );
    }
  }

}
