export function deviceInput() {
  let id = localStorage.getItem("globalchat.installation");
  if (!id) {
    // Older workspace sign-ins used a second key. Reuse it to retain the
    // server device UUID (and its encrypted history) on this browser.
    id = localStorage.getItem("globalchat.workspace.installation") ??
      `web-${crypto.randomUUID()}`;
    localStorage.setItem("globalchat.installation", id);
  }
  return {
    installation_id: id,
    platform: "WEB",
    device_name: "GlobalChat Web",
    app_version: "1.0.0",
  };
}
