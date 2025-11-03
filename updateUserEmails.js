// Google Firebaseのユーザー情報からメールアドレスを取得し、Firestoreのusersコレクションに保存するスクリプト
// 管理者権限で実行（ローカルPCやCloud Functionsなど）
const admin = require("firebase-admin");

// サービスアカウントキーを使って初期化
admin.initializeApp({
  credential: admin.credential.cert(require("./serviceAccountKey.json")),
});

const db = admin.firestore();
const auth = admin.auth();

async function updateEmails() {
  const usersSnap = await db.collection("users").get();
  for (const doc of usersSnap.docs) {
    const uid = doc.id;
    const data = doc.data();
    // emailフィールドが既に存在する場合はスキップ
    if (data.email) {
      console.log(`Skipped: ${uid} (already has email)`);
      continue;
    }
    try {
      const userRecord = await auth.getUser(uid);
      const email = userRecord.email;
      if (email) {
        await db.collection("users").doc(uid).set({ email }, { merge: true });
        console.log(`Updated: ${uid} -> ${email}`);
      } else {
        console.log(`No email found for: ${uid}`);
      }
    } catch (e) {
      console.log(`Failed: ${uid}`, e.message);
    }
  }
}

updateEmails();
