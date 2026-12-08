import 'dart:convert';
import 'package:domolia/ai/openrouter.dart';
import 'package:domolia/ai/settings.dart';
import 'package:domolia/chat/conversation.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

void main() {
  test('exact request, raw UTF-8, full history, no system prompt', () async {
    final bodies = <Map>[];
    final provider = OpenRouter(clientFactory: () => MockClient((request) async {
      expect(request.url.toString(), 'https://openrouter.ai/api/v1/chat/completions');
      expect(request.headers['authorization'], 'Bearer fake');
      bodies.add(jsonDecode(request.body) as Map);
      return http.Response.bytes(utf8.encode(jsonEncode({
        'choices': [{'message': {'content': '  **Été**\n<b>brut</b>  '}, 'finish_reason':'stop'}],
      })), 200);
    }));
    final conversation = Conversation(provider);
    const settings = AiSettings(key:'fake', model:'test/model');
    await conversation.send(settings,'Bonjour');
    await conversation.send(settings,'Continue');
    expect(bodies.first, {'model':'test/model','messages':[{'role':'user','content':'Bonjour'}],'stream':false});
    expect(bodies.last['messages'], [
      {'role':'user','content':'Bonjour'},
      {'role':'assistant','content':'  **Été**\n<b>brut</b>  '},
      {'role':'user','content':'Continue'},
    ]);
    conversation.clear();
    expect(conversation.messages,isEmpty);
  });

  test('HTTP failure does not alter history and permits retry', () async {
    var count = 0;
    final provider = OpenRouter(clientFactory: () => MockClient((_) async {
      count++;
      return count == 2
        ? http.Response('{"error":{"message":"secret"}}', 401)
        : http.Response('{"choices":[{"message":{"content":"ok"}}]}', 200);
    }));
    final conversation = Conversation(provider);
    const settings = AiSettings(key:'fake',model:'test/model');
    await conversation.send(settings,'one');
    await expectLater(conversation.send(settings,'two'), throwsA(isA<AiException>()));
    expect(conversation.messages.length,2);
    expect(conversation.busy,false);
    await conversation.send(settings,'two');
    expect(conversation.messages.length,4);
  });

  test('malformed, empty, provider error and truncated responses', () {
    for (final raw in ['bad','null','{}','{"error":{}}','{"choices":[{"message":{"content":""}}]}']) {
      expect(() => OpenRouter.decode(200,utf8.encode(raw)), throwsA(isA<AiException>()));
    }
    expect(OpenRouter.decode(200,utf8.encode('{"choices":[{"message":{"content":"partial"},"finish_reason":"length"}]}')).truncated,true);
  });
}
