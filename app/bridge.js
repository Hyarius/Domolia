// Install the handshake synchronously, before the document finishes loading.
(() => {
  let port
  let counter = 0
  const requests = new Map()
  const ready = new Promise(resolve => {
    window.addEventListener('message', event => {
      if (port || event.data !== 'domolia' || !event.ports[0] || event.source) return
      port = event.ports[0]
      port.onmessage = event => {
        const {id, value, error, trace} = JSON.parse(event.data)
        const task = requests.get(id)
        if (!task) return
        if (trace) {
          try { task.onTrace?.(trace) } catch { /* A diagnostic cannot settle the request. */ }
          return
        }
        requests.delete(id)
        if (error) task.reject(new Error(error))
        else task.resolve(value)
      }
      resolve()
    })
  })
  window.nativeCall = async (op, body = {}, signal, onTrace) => {
    let timer
    try {
      await Promise.race([ready, new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('device')), 6000)
      })])
    } finally { clearTimeout(timer) }
    return new Promise((resolve, reject) => {
      const id = String(++counter)
      if (signal?.aborted) return reject(new Error('cancel'))
      requests.set(id, {resolve, reject, onTrace})
      signal?.addEventListener('abort', () => {
        if (!requests.delete(id)) return
        port.postMessage(JSON.stringify({id, op:'cancel', body:{id}}))
        reject(new Error('cancel'))
      }, {once:true})
      port.postMessage(JSON.stringify({op,id,body}))
    })
  }
})()
