// Only IndexedDB can structured-clone a CryptoKey. Never persist credentials
// in the JSON fallback or send the key outside this browser.
export function canRemember() {
  return Boolean(globalThis.indexedDB && globalThis.crypto?.subtle);
}
const encoder = new TextEncoder();
function binding({ url, user }) {
  return encoder.encode(JSON.stringify(["tasks-login-v1", url, user]));
}
export async function createAccount({ url, user, password }, remember) {
  const account = { url, user };
  if (!remember) return account;
  if (!canRemember()) throw Error("此浏览器无法保存登录，请取消勾选后重试。");
  const key = await crypto.subtle.generateKey(
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: binding(account) },
    key,
    encoder.encode(password),
  );
  return { ...account, login: { key, iv, ciphertext } };
}
export async function restoreClient(account, connect) {
  if (!account?.login) return null;
  const { key, iv, ciphertext } = account.login;
  const bytes = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv, additionalData: binding(account) },
    key,
    ciphertext,
  );
  return connect({
    user: account.user,
    url: account.url,
    password: new TextDecoder().decode(bytes),
  });
}
