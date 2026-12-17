// ============================================================
// service-worker.js — オフライン対応の担当
//
// 最初に開いたとき、アプリのファイルをキャッシュ（保存）して
// おき、次からはネットがなくても開けるようにする。
//
// 取得時は「まずネットから取る」方式（network-first）。
// キャッシュ優先にすると、更新したのに古い画面が出続ける
// ことがあるため（ポモドーロで実際に起きた）。
// ファイルを更新したら CACHE_NAME の数字を上げること。
// ============================================================

const CACHE_NAME = "kakeibo-v7";
const FILES_TO_CACHE = [
  ".",
  "index.html",
  "style.css",
  "app.js",
  "manifest.webmanifest",
  "firebase-config.js",
  "icons/icon-192.png",
  "icons/icon-512.png",
];

// インストール時: ファイルをまとめてキャッシュする
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(FILES_TO_CACHE))
  );
  self.skipWaiting();
});

// 有効化時: 古いバージョンのキャッシュを消す
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
    )
  );
  self.clients.claim();
});

// 取得時: まずネット、ダメならキャッシュ
self.addEventListener("fetch", (event) => {
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        const copy = response.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});
