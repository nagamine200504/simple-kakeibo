// ============================================================
// firebase-config.js — Firebase の接続先の設定
//
// Firebase コンソールで Web アプリを登録したときに表示される
// firebaseConfig をここに入れる。apiKey などは「どのプロジェクト
// か」を示す識別子で、公開されても問題ないもの。記録を守るのは
// Firestore のセキュリティルール（本人だけ読み書き可能）の方。
//
// null の間は同期機能がオフになり、今までどおりこの端末だけに
// 記録される。
// ============================================================

window.FIREBASE_CONFIG = {
  apiKey: "AIzaSyDimjRhIjd4VX5w1uwSe7xl7qJz_fR5bIc",
  authDomain: "simple-kakeibo-9ab78.firebaseapp.com",
  projectId: "simple-kakeibo-9ab78",
  storageBucket: "simple-kakeibo-9ab78.firebasestorage.app",
  messagingSenderId: "771774915653",
  appId: "1:771774915653:web:4f8b9a1d304f97be93af2c",
};
