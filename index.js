const functions = require('firebase-functions');
const admin = require('firebase-admin');
const crypto = require('crypto');
admin.initializeApp();

const ADMIN_UID = '7F8O3GEfg7dBRURVILlCFWLNPLB2';

exports.adminResetEmployeePassword = functions.https.onCall(async (data, context) => {
  if (!context.auth || context.auth.uid !== ADMIN_UID) {
    throw new functions.https.HttpsError('permission-denied', 'مدير النظام فقط يمكنه إعادة تعيين كلمة المرور.');
  }
  const employeeId = String(data && data.employeeId || '').trim();
  if (!employeeId || employeeId.length > 128) {
    throw new functions.https.HttpsError('invalid-argument', 'معرّف الموظف غير صحيح.');
  }
  const staffSnap = await admin.firestore().collection('staff').doc(employeeId).get();
  if (!staffSnap.exists || staffSnap.data().status === 'غير نشط') {
    throw new functions.https.HttpsError('not-found', 'الموظف غير موجود أو موقوف.');
  }
  const users = await admin.firestore().collection('users').where('employeeId', '==', employeeId).limit(2).get();
  if (users.size !== 1) {
    throw new functions.https.HttpsError('failed-precondition', users.empty ? 'لا يوجد حساب دخول مرتبط بهذا الموظف.' : 'يوجد أكثر من حساب مرتبط بالسجل؛ أصلح التكرار أولًا.');
  }
  const userDoc = users.docs[0];
  const uid = userDoc.id;
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%';
  const random = crypto.randomBytes(24);
  let temporaryPassword = '';
  for (let i = 0; i < 18; i++) temporaryPassword += alphabet[random[i] % alphabet.length];
  // Ensure the temporary credential satisfies common Firebase password requirements.
  temporaryPassword = 'A7!' + temporaryPassword.slice(3);
  await admin.auth().updateUser(uid, { password: temporaryPassword });
  await userDoc.ref.set({ mustChangePassword: true, passwordResetAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
  return { temporaryPassword };
});

exports.adminDeleteEmployeeAndLeaves = functions.runWith({ timeoutSeconds: 120, memory: '512MB' }).https.onCall(async (data, context) => {
  let stage = 'authorization';
  try {
    if (!context.auth || context.auth.uid !== ADMIN_UID) {
      throw new functions.https.HttpsError('permission-denied', 'مدير النظام فقط يمكنه حذف الموظف وبياناته.');
    }
    const employeeId = String(data && data.employeeId || '').trim();
    if (!employeeId || employeeId.length > 128) {
      throw new functions.https.HttpsError('invalid-argument', 'معرّف الموظف غير صحيح.');
    }
    const db = admin.firestore();
    const staffRef = db.collection('staff').doc(employeeId);
    stage = 'read-employee';
    const staffSnap = await staffRef.get();
    if (!staffSnap.exists) throw new functions.https.HttpsError('not-found', 'سجل الموظف غير موجود؛ تحقق هل اكتمل الحذف جزئيًا بالفعل.');
    const employee = staffSnap.data();
    stage = 'read-related-records';
    const [requests, calendar, invites, users] = await Promise.all([
      db.collection('requests').where('staffId', '==', employeeId).get(),
      db.collection('calendar').where('staffId', '==', employeeId).get(),
      db.collection('invites').where('employeeId', '==', employeeId).get(),
      db.collection('users').where('employeeId', '==', employeeId).get()
    ]);
    stage = 'disable-auth-accounts';
    const existingAuthUsers = [];
    for (const userDoc of users.docs) {
      try {
        await admin.auth().updateUser(userDoc.id, { disabled: true });
        existingAuthUsers.push(userDoc.id);
      } catch (err) {
        if (err.code !== 'auth/user-not-found') throw err;
      }
    }
    const refs = [
      ...requests.docs.map(d => d.ref), ...calendar.docs.map(d => d.ref),
      ...invites.docs.map(d => d.ref), ...users.docs.map(d => d.ref),
      db.collection('rosterPublic').doc(employeeId), staffRef
    ];
    stage = 'delete-firestore-records';
    for (let i = 0; i < refs.length; i += 400) {
      const batch = db.batch();
      refs.slice(i, i + 400).forEach(ref => batch.delete(ref));
      await batch.commit();
    }
    stage = 'delete-auth-accounts';
    for (const uid of existingAuthUsers) {
      try { await admin.auth().deleteUser(uid); }
      catch (err) { if (err.code !== 'auth/user-not-found') throw err; }
    }
    stage = 'write-audit-record';
    await db.collection('audit').add({
      action: 'حذف موظف وبيانات إجازاته', employeeId,
      employeeName: employee.name || '', employeeNo: employee.no || '',
      details: `حُذفت الطلبات: ${requests.size}، سجلات التقويم: ${calendar.size}، الدعوات: ${invites.size}، حسابات الدخول: ${users.size}`,
      adminName: context.auth.token.email || context.auth.uid,
      at: admin.firestore.FieldValue.serverTimestamp()
    });
    return { deleted: { requests: requests.size, calendar: calendar.size, invites: invites.size, users: users.size } };
  } catch (err) {
    if (err instanceof functions.https.HttpsError) throw err;
    console.error('adminDeleteEmployeeAndLeaves failed', { stage, employeeId: data && data.employeeId, code: err.code, message: err.message, stack: err.stack });
    throw new functions.https.HttpsError('internal', `فشل الحذف في خطوة ${stage}: ${err.message || err.code || 'خطأ غير معروف'}`, { stage, code: err.code || null });
  }
});
