// Quota and free-model data: used by Providers (Free tab/catalog) and Overview.
// Kept here so loadQuota/bindFree remain the shared helpers.
let quotaData = null, freeData = null, agentData = null;
function loadQuota() { Promise.all([api('GET', '/api/quota'), api('GET', '/api/free')]).then(([q, f]) => { quotaData = q.quota; agentData = q.agents || {}; freeData = f.rows; if (tab === 'providers') render(); }, (e) => { quotaData ||= {}; agentData ||= {}; freeData ||= []; toast(e.message); if (tab === 'providers') render(); }); }
function bindFree() {
  document.querySelectorAll('[data-loadfree]').forEach((lf) => lf.onclick = async () => { lf.disabled = true; lf.textContent = 'Loading…'; try { freeModels = (await api('GET', '/api/models')).models; toast(`${freeModels.length} free models`); } catch (e) { toast(e.message); } render(); });
}
