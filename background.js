/* Minimal service worker. Capture state lives in the content script and the
 * MOM generation/fetch happens in the popup (which has host_permissions for
 * localhost, so it can call Ollama without CORS issues). This worker only
 * exists to satisfy MV3 and could host future background tasks. */
chrome.runtime.onInstalled.addListener(() => {
  console.log('Meet MOM Generator installed.');
});
