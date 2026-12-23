const functions = require('firebase-functions');
const admin = require('firebase-admin');
const crypto = require('crypto');
admin.initializeApp();

const ADMIN_UID = '7F8O3GEfg7dBRURVILlCFWLNPLB2';

exports.adminResetEmployeePassword = functions.https.onCall(async (data, context) => {
  let stage = 'authorization';
  try {
    if (!context.auth || context.auth.uid !== ADMIN_UID) {
      throw new functions.https.HttpsError('permission-denied', 'مدير النظام فقط يمكنه إعادة تعيين كلمة المرور.');
    }
    const employeeId = String(data && data.employeeId || '').trim();
    if (!employeeId || employeeId.length > 128) {
      throw new functions.https.HttpsError('invalid-argument', 'معرّف الموظف غير صحيح.');
    }
    stage = 'read-employee';
    const staffSnap = await admin.firestore().collection('staff').doc(employeeId).get();
    if (!staffSnap.exists || staffSnap.data().status === 'غير نشط') {
      throw new functions.https.HttpsError('not-found', 'الموظف غير موجود أو موقوف.');
    }
    stage = 'find-login-account';
    const users = await admin.firestore().collection('users').where('employeeId', '==', employeeId).limit(2).get();
    if (users.size !== 1) {
      throw new functions.https.HttpsError('failed-precondition', users.empty ? 'لا يوجد حساب دخول مرتبط بهذا الموظف.' : 'يوجد أكثر من حساب مرتبط بالسجل؛ أصلح التكرار أولًا.');
    }
    const userDoc = users.docs[0];
    const uid = userDoc.id;
    // Build a strong temporary password that always contains upper, lower, digit and symbol.
    const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnopqrstuvwxyz', '23456789', '!@#$%'];
    const all = sets.join('');
    const chars = sets.map(set => set[crypto.randomInt(set.length)]);
    while (chars.length < 16) chars.push(all[crypto.randomInt(all.length)]);
    for (let i = chars.length - 1; i > 0; i--) {
      const j = crypto.randomInt(i + 1);
      [chars[i], chars[j]] = [chars[j], chars[i]];
    }
    const temporaryPassword = chars.join('');
    stage = 'update-auth-password';
    await admin.auth().updateUser(uid, { password: temporaryPassword });
    stage = 'mark-must-change';
    await userDoc.ref.set({ mustChangePassword: true, passwordResetAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
    return { temporaryPassword };
  } catch (err) {
    if (err instanceof functions.https.HttpsError) throw err;
    const code = String(err && err.code || '');
    console.error('adminResetEmployeePassword failed', { stage, code, message: err && err.message });
    if (code === 'auth/user-not-found') {
      throw new functions.https.HttpsError('failed-precondition', 'حساب الدخول مسجل في قاعدة البيانات لكنه غير موجود في Firebase Authentication (ربما حُذف). يلزم إنشاء الحساب من جديد بكود تفعيل.');
    }
    if (code === 'auth/invalid-password' || code === 'auth/password-does-not-meet-requirements') {
      throw new functions.https.HttpsError('failed-precondition', 'سياسة كلمات المرور في Firebase رفضت كلمة المرور المؤقتة. راجع إعدادات سياسة كلمات المرور في Authentication.');
    }
    if (code === 'permission-denied' || code === 'auth/insufficient-permission' || /permission|iam/i.test(String(err && err.message))) {
      throw new functions.https.HttpsError('permission-denied', 'حساب الخدمة الخاص بالدالة لا يملك صلاحية تعديل مستخدمي Authentication. راجع صلاحيات IAM.');
    }
    throw new functions.https.HttpsError('internal', 'فشل إعادة التعيين في مرحلة (' + stage + ') — ' + (code || (err && err.message) || 'خطأ غير معروف'));
  }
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
