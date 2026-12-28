// State machine for GitHub release checks and in-place Android updates.
const busy = phase => ['checking','downloading','installing'].includes(phase)

export function createUpdater(api, onChange=()=>{}) {
  const state={phase:'idle', current:null, latest:null, progress:null, error:'', channel:'dev-latest'}
  let controller=null
  const emit=()=>{ try { onChange(state) } catch { /* The settings screen can be closed. */ } }
  const cleanError=problem=>String(problem?.message || 'updateCheck')

  async function init() {
    try {
      const info=await api('version')
      if (Number.isFinite(info?.versionCode)) {
        state.current={versionCode:info.versionCode,versionName:info.versionName||'',packageName:info.packageName||''}
        emit()
      }
    } catch { /* Older native shell without update support. */ }
  }

  async function check() {
    if (busy(state.phase)) return
    state.phase='checking'; state.error=''; state.latest=null; state.progress=null
    emit()
    try {
      const result=await api('updateCheck')
      if (!result || typeof result!=='object') throw new Error('updateFormat')
      if (result.current && Number.isFinite(result.current.versionCode)) state.current=result.current
      if (result.channel) state.channel=result.channel
      state.latest=result.latest && Number.isFinite(result.latest.versionCode) ? result.latest : null
      state.phase=result.available ? 'available' : 'upToDate'
    } catch (problem) {
      state.phase='error'; state.error=cleanError(problem)
    }
    emit()
  }

  async function apply() {
    if (busy(state.phase) || !state.latest) return
    const latest=state.latest
    controller=new AbortController()
    state.phase='downloading'; state.error=''; state.progress={received:0,total:latest.size||0}
    emit()
    try {
      await api('updateDownload',{versionCode:latest.versionCode},controller.signal,event=>{
        if (event?.stage==='download') {
          state.progress={received:event.received||0,total:event.total||latest.size||0}
          emit()
        }
      })
      state.phase='installing'; state.progress=null
      emit()
      const outcome=await api('updateInstall',{versionCode:latest.versionCode})
      state.phase=outcome?.status==='cancelled'?'cancelled':'installed'
    } catch (problem) {
      if (problem?.message==='cancel') { state.phase='cancelled'; state.progress=null }
      else { state.phase='error'; state.error=cleanError(problem); state.progress=null }
    } finally {
      controller=null
      emit()
    }
  }

  function cancel() { controller?.abort() }

  return { state, init, check, apply, cancel }
}
