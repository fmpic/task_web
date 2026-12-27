// Keep the queue and the view in the same transaction, including on reload.
const key = "tasks.workspace.v2";
function initial() {
  const legacy = localStorage.getItem("tasks.local.1");
  return {
    revision: 0,
    local: legacy ? JSON.parse(legacy) : { lists: [], tasks: [] },
  };
}
let opened;
function database() {
  return (opened ??= new Promise((resolve, reject) => {
    const req = indexedDB.open("tasks-web", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("state");
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
  }));
}
export async function workspace(next) {
  const check = (current) => {
    if (next && next.revision !== (current?.revision || 0) + 1)
      throw Error("另一标签页已修改清单，请刷新页面后再操作。");
    return next || current || initial();
  };
  if (!globalThis.indexedDB) {
    if (next?.account?.login) throw Error("无法在当前浏览器保存登录。");
    const result = check(JSON.parse(localStorage.getItem(key) || "null"));
    if (next) localStorage.setItem(key, JSON.stringify(result));
    return result;
  }
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("state", next ? "readwrite" : "readonly");
    const store = tx.objectStore("state");
    const read = store.get(key);
    let result;
    read.onsuccess = () => {
      try {
        result = check(read.result);
        if (next) store.put(next, key);
      } catch (err) {
        reject(err);
        tx.abort();
      }
    };
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(tx.error || Error("无法写入本地数据库"));
  });
}
