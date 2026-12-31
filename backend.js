/* =========================================================================
   مشوار — وحدة الخلفية الوحيدة
   كل قراءة أو كتابة على Firebase بتحصل من هنا. مفيش أي كود تاني في التطبيق
   بيتكلم مع قاعدة البيانات مباشرة.
   ========================================================================= */
(function () {
  var cfg = window.MISHWAR_FIREBASE_CONFIG || {};
  var placeholders = ['apiKey', 'databaseURL', 'projectId', 'appId'];
  var configured = true;
  for (var i = 0; i < placeholders.length; i++) {
    var v = String(cfg[placeholders[i]] || '');
    if (!v || v.indexOf('PASTE') === 0 || v.indexOf('PASTE_') > -1) configured = false;
  }

  var app = null, auth = null, db = null, ready = false, loading = null;

  function loadScripts() {
    if (loading) return loading;
    var urls = [
      'https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js',
      'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth-compat.js',
      'https://www.gstatic.com/firebasejs/10.12.2/firebase-database-compat.js'
    ];
    loading = new Promise(function (res, rej) {
      var i = 0;
      (function next() {
        if (i >= urls.length) return res();
        var s = document.createElement('script');
        s.src = urls[i++]; s.async = false;
        s.onload = next;
        s.onerror = function () { rej(new Error('firebase-sdk-load')); };
        document.head.appendChild(s);
      })();
    });
    return loading;
  }

  var B = { configured: configured, ready: false, lastError: null };

  B.init = function () {
    if (!configured) return Promise.resolve(false);
    if (ready) return Promise.resolve(true);
    return loadScripts().then(function () {
      if (!window.firebase) throw new Error('firebase-sdk-missing');
      app = window.firebase.apps && window.firebase.apps.length ? window.firebase.app() : window.firebase.initializeApp(cfg);
      auth = window.firebase.auth();
      db = window.firebase.database();
      try { auth.setPersistence(window.firebase.auth.Auth.Persistence.LOCAL); } catch (e) {}
      ready = true; B.ready = true;
      B.startClock();
      return true;
    }).catch(function (e) { B.lastError = e.message; return false; });
  };

  /* ---------------- auth ---------------- */
  B.onAuth = function (cb) {
    if (!ready) return;
    auth.onAuthStateChanged(function (u) { cb(u ? { uid: u.uid, email: u.email } : null); });
  };
  B.signUp = function (email, password) {
    return auth.createUserWithEmailAndPassword(email, password).then(function (c) { return c.user; });
  };
  B.signIn = function (email, password) {
    return auth.signInWithEmailAndPassword(email, password).then(function (c) { return c.user; });
  };
  B.signOut = function () { return auth.signOut(); };
  B.currentUid = function () { return auth && auth.currentUser ? auth.currentUser.uid : null; };
  B.errorText = function (e) {
    var c = (e && (e.code || e.message)) || '';
    if (c.indexOf('email-already-in-use') > -1) return 'الإيميل ده متسجل قبل كده — جرب تسجل دخول.';
    if (c.indexOf('invalid-email') > -1) return 'الإيميل مش صحيح.';
    if (c.indexOf('weak-password') > -1) return 'الباسورد ضعيف — ٦ حروف على الأقل.';
    if (c.indexOf('wrong-password') > -1 || c.indexOf('invalid-credential') > -1) return 'الإيميل أو الباسورد غلط.';
    if (c.indexOf('user-not-found') > -1) return 'مفيش حساب بالإيميل ده.';
    if (c.indexOf('too-many-requests') > -1) return 'محاولات كتير — استنى شوية وجرب تاني.';
    if (c.indexOf('network') > -1) return 'مفيش نت — جرب تاني.';
    if (c.indexOf('permission') > -1) return 'مش مسموح بالعملية دي — راجع قواعد قاعدة البيانات.';
    return 'حصلت مشكلة: ' + c;
  };

  /* ---------------- users ---------------- */
  B.saveUser = function (uid, data) { return db.ref('users/' + uid).update(data); };
  B.watchUser = function (uid, cb) {
    var ref = db.ref('users/' + uid);
    var fn = ref.on('value', function (s) { cb(s.val() || {}); });
    return function () { ref.off('value', fn); };
  };

  /* ---------------- settings (fares / commission / orders switch) ---------------- */
  B.watchSettings = function (cb) {
    var ref = db.ref('settings/rates');
    var fn = ref.on('value', function (s) { cb(s.val() || null); });
    return function () { ref.off('value', fn); };
  };
  B.saveSettings = function (obj) { return db.ref('settings/rates').update(obj); };
  B.isAdmin = function (uid) {
    return db.ref('admins/' + uid).get().then(function (s) { return s.val() === true; });
  };

  B.watchFinishedOrders = function (cb, errCb) {
    var ref = db.ref('orders').orderByChild('status').equalTo('finished');
    var fn = ref.on('value', function (s) {
      var out = [];
      s.forEach(function (c) { var v = c.val() || {}; v.id = c.key; out.push(v); });
      cb(out);
    }, function (e) { if (errCb) errCb(e); else cb([], e); });
    return function () { ref.off('value', fn); };
  };

  /* ---------------- ratings ---------------- */
  B.rate = function (driverUid, orderId, stars, comment) {
    return db.ref('driverRatings/' + driverUid + '/' + orderId).set({
      stars: Number(stars), comment: comment || '', by: auth.currentUser.uid, at: Date.now()
    });
  };
  B.watchRatings = function (driverUid, cb, errCb) {
    var ref = db.ref('driverRatings/' + driverUid);
    var fn = ref.on('value', function (s) {
      var out = [];
      s.forEach(function (c) { var v = c.val() || {}; v.orderId = c.key; out.push(v); });
      cb(out);
    }, function (e) { if (errCb) errCb(e); else cb([], e); });
    return function () { ref.off('value', fn); };
  };

  /* ---------------- commission settlements (admin) ---------------- */
  B.settle = function (entry) { return db.ref('settlements').push(entry); };
  B.watchSettlements = function (cb, errCb) {
    var ref = db.ref('settlements').limitToLast(500);
    var fn = ref.on('value', function (s) {
      var out = [];
      s.forEach(function (c) { var v = c.val() || {}; v.id = c.key; out.push(v); });
      cb(out);
    }, function (e) { if (errCb) errCb(e); else cb([], e); });
    return function () { ref.off('value', fn); };
  };

  /* ---------------- driver car profile ---------------- */
  B.saveCar = function (uid, car, name) {
    var u = {};
    u['users/' + uid + '/car'] = car;
    u['driversPublic/' + uid] = { name: name || '', car: car, updatedAt: Date.now() };
    return db.ref().update(u);
  };
  B.getDriverPublic = function (uid) {
    return db.ref('driversPublic/' + uid).get().then(function (s) { return s.val() || null; });
  };

  /* ---------------- owner (admin) ---------------- */
  /* v14: موافقة الإدارة اتشالت — الكابتن والعميل بيتفقوا على السعر بينهم،
     فمفيش watchPending/approve/decline/logApproval خلاص. */
  B.watchUsers = function (cb) {
    var ref = db.ref('users');
    var fn = ref.on('value', function (s) {
      var out = [];
      s.forEach(function (c) { var v = c.val() || {}; v.uid = c.key; out.push(v); });
      out.sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
      cb(out);
    }, function (e) { cb([], e); });
    return function () { ref.off('value', fn); };
  };
  /* ---------------- delete an account (admin) ----------------
     العميل ما يقدرش يحذف تسجيل دخول حد تاني من الـSDK. اللي بنعمله:
     بنشيل ملف الشخص وبياناته الجانبية، بنلغي مشاويره اللي لسه مفتوحة،
     وبنسيب علامة في /deletedUsers للسجل. تسجيل الدخول نفسه بيفضل في Firebase. */
  B.deleteAccount = function (uid, info) {
    info = info || {};
    var live = [];
    function collect(s) {
      s.forEach(function (c) {
        var v = c.val() || {};
        if (v.status && v.status !== 'finished' && v.status !== 'cancelled') live.push(c.key);
      });
    }
    return Promise.all([
      db.ref('orders').orderByChild('customerId').equalTo(uid).once('value'),
      db.ref('orders').orderByChild('driverId').equalTo(uid).once('value')
    ]).then(function (snaps) {
      snaps.forEach(collect);
      var updates = {}, now = Date.now();
      live.forEach(function (id) {
        updates['orders/' + id + '/status'] = 'cancelled';
        updates['orders/' + id + '/cancelledNote'] = 'الحساب ده اتشال من الإدارة';
        updates['orders/' + id + '/updatedAt'] = now;
        updates['openOrders/' + id] = null;
      });
      updates['deletedUsers/' + uid] = {
        name: info.name || '', phone: info.phone || '', role: info.role || '',
        cancelledOrders: live.length, deletedAt: now,
        deletedBy: (auth.currentUser ? auth.currentUser.uid : null)
      };
      updates['users/' + uid] = null;
      updates['userOrders/' + uid] = null;
      updates['driversPublic/' + uid] = null;
      updates['driverRatings/' + uid] = null;
      return db.ref().update(updates);
    });
  };
  B.watchDeleted = function (cb, errCb) {
    var ref = db.ref('deletedUsers').limitToLast(100);
    var fn = ref.on('value', function (s) {
      var out = [];
      s.forEach(function (c) { var v = c.val() || {}; v.uid = c.key; out.push(v); });
      out.sort(function (a, b) { return (b.deletedAt || 0) - (a.deletedAt || 0); });
      cb(out);
    }, function (e) { if (errCb) errCb(e); else cb([], e); });
    return function () { ref.off('value', fn); };
  };
  B.setBan = function (uid, banned) { return db.ref('users/' + uid).update({ banned: !!banned, bannedAt: banned ? Date.now() : null }); };

  /* ---------------- orders ---------------- */
  B.newOrderId = function () { return db.ref('orders').push().key; };
  B.createOrder = function (id, order) {
    var updates = {};
    updates['orders/' + id] = order;
    updates['openOrders/' + id] = {
      customerId: order.customerId, customerName: order.customerName,
      from: order.from, to: order.to, km: order.km, min: order.min,
      ask: order.ask, offer: order.offer, createdAt: order.createdAt
    };
    /* from/to بيتنقلوا كاملين، فعلامة المكان اللي الزبون كتبها بتوصل للكابتن زي ما هي */
    return db.ref().update(updates);
  };
  B.updateOrder = function (id, patch) { return db.ref('orders/' + id).update(patch); };
  B.closeOpen = function (id) { return db.ref('openOrders/' + id).remove(); };
  B.watchOrder = function (id, cb) {
    var ref = db.ref('orders/' + id);
    var fn = ref.on('value', function (s) { cb(s.val() || null); }, function (e) { cb(null, e); });
    return function () { ref.off('value', fn); };
  };
  B.watchOpenOrders = function (cb) {
    var ref = db.ref('openOrders').limitToLast(40);
    var fn = ref.on('value', function (s) {
      var out = [];
      s.forEach(function (c) { var v = c.val() || {}; v.id = c.key; out.push(v); });
      out.sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
      cb(out);
    }, function (e) { cb([], e); });
    return function () { ref.off('value', fn); };
  };
  B.setHistory = function (uid, orderId, summary) {
    return db.ref('userOrders/' + uid + '/' + orderId).set(summary);
  };
  B.watchHistory = function (uid, cb, errCb) {
    var ref = db.ref('userOrders/' + uid).limitToLast(60);
    var fn = ref.on('value', function (s) {
      var out = [];
      s.forEach(function (c) { var v = c.val() || {}; v.id = c.key; out.push(v); });
      out.sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
      cb(out);
    }, function (e) { if (errCb) errCb(e); else cb([], e); });
    return function () { ref.off('value', fn); };
  };
  B.getActive = function (uid) {
    return db.ref('users/' + uid + '/activeOrder').once('value').then(function (s) {
      return s.val() || null;
    });
  };
  B.setActive = function (uid, orderId) {
    return db.ref('users/' + uid + '/activeOrder').set(orderId || null);
  };
  B.myOrders = function (uid, role) {
    var field = role === 'driver' ? 'driverId' : 'customerId';
    return db.ref('orders').orderByChild(field).equalTo(uid).limitToLast(60).get()
      .then(function (s) {
        var out = [];
        s.forEach(function (c) { var v = c.val() || {}; v.id = c.key; out.push(v); });
        out.sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
        return out;
      });
  };
  /* ---------------- موقع الكابتن الحقيقي (live GPS) ----------------
     الكابتن بيبعت مكانه وهو على المشوار، والعميل بيقرأ نفس المكان من
     orders/<id>/driverLoc. الوقت بيتكتب بساعة السيرفر (ServerValue) عشان
     فارق ساعة تليفون الكابتن وتليفون العميل ما يخليش الموقع يبان قديم أو جديد غلط. */
  var clockOffset = 0;
  B.now = function () { return Date.now() + clockOffset; };
  B.startClock = function () {
    try {
      db.ref('.info/serverTimeOffset').on('value', function (s) { clockOffset = Number(s.val()) || 0; });
    } catch (e) {}
  };
  B.pushDriverLoc = function (orderId, p) {
    var v = {
      lat: Math.round(p.lat * 1e6) / 1e6,
      lng: Math.round(p.lng * 1e6) / 1e6,
      acc: Math.round(Number(p.acc) || 0),
      at: window.firebase.database.ServerValue.TIMESTAMP
    };
    if (p.hdg != null && isFinite(p.hdg)) v.hdg = Math.round(p.hdg);
    if (p.spd != null && isFinite(p.spd)) v.spd = Math.round(p.spd * 10) / 10;
    return db.ref('orders/' + orderId + '/driverLoc').set(v);
  };
  B.clearDriverLoc = function (orderId) {
    return db.ref('orders/' + orderId + '/driverLoc').remove();
  };

  B.messages = function (orderId, cb) {
    var ref = db.ref('orders/' + orderId + '/messages').limitToLast(80);
    var fn = ref.on('value', function (s) {
      var out = [];
      s.forEach(function (c) { var v = c.val() || {}; v.id = c.key; out.push(v); });
      cb(out);
    }, function (e) { cb([], e); });
    return function () { ref.off('value', fn); };
  };
  B.sendMessage = function (orderId, msg) { return db.ref('orders/' + orderId + '/messages').push(msg); };

  window.Backend = B;
})();
