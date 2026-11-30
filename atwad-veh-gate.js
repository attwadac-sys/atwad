/*
 * atwad-veh-gate.js — بوابة فحص المركبة الأسبوعي
 *
 * الفكرة: لا يُسجَّل شيء في النظام من جهة الفني (إغلاق زيارة، قبض،
 * عميل بلا موعد، مصروف بنزين) ما دام فحص المركبة الأسبوعي لم يُسجَّل.
 * الفني مشغول أو ينسى — فالنظام هو الذي يذكّره ويوقفه، لا المدير.
 *
 * مصدر الحقيقة واحد: vehicles / vehicleChecks / vehicleSettings كما
 * تكتبها صفحة الفحص (atwad-technician-vehicles-preview.html)، وحساب
 * الأسبوع هنا نسخةٌ مطابقة لحسابها: يبدأ يوم الاستحقاق (dueDay) ولا
 * يسقط بتأخّر يوم.
 *
 * درجة الإلزام تُقرأ من vehicleSettings.enforce:
 *   'block'  → يُمنع التسجيل وتظهر نافذة تحوّل الفني لصفحة الفحص
 *   غير ذلك  → تنبيه فقط ويُسمح بالتسجيل (الوضع القديم)
 * فالإدارة تفعّل المنع من صفحة المركبات بلا تعديل برمجي.
 *
 * (نوفمبر 2026) البوابة تشمل أيضاً الصيانة الدورية: تغيير الزيت كل oilKm
 * وفحص الورشة كل shopKm. تجاوز الموعد (المتبقي ≤ 0) يمنع التسجيل مثل الفحص
 * الأسبوعي، والاقتراب (≤ warnKm) تنبيه فقط. الفني يرفع المنع بنفسه بتسجيل
 * التغيير (صورة الفاتورة اختيارية)؛ يُكتب في vehicles/{id}/lastOilKm و lastOilDate
 * بصيغة «YYYY-MM-DD·اسم» ليعرف المدير أن القيد من الفني وأن التكلفة لم
 * تُدخل بعد، ثم يسجّلها هو من «تسجيل صيانة» فتُستبدل بالتاريخ الصافي.
 * زر «أبلغ الإدارة» يفتح واتساب على vehicleSettings.adminPhone.
 *
 * الاستعمال في أي صفحة:
 *   AtwadVehGate.guard({ tech:'أحمد', lang:'ar' }).then(function(ok){ if(ok) ... });
 *   AtwadVehGate.guard({ vehicleId:'xyz', lang:'ar' })   ← لمصروف البنزين: مركبة محددة
 *
 * عند تعذّر القراءة من القاعدة (شبكة) تُفتح البوابة ولا تُغلق — خطأٌ
 * تقني لا يجوز أن يوقف عمل الفني، ويُسجَّل في console للمتابعة.
 */
(function () {
  'use strict';

  var CACHE_MS = 60 * 1000;          // قراءة واحدة لكل دقيقة تكفي
  var CHECK_URL = 'atwad-technician-vehicles-preview.html';

  var _cache = null;                 // { at, vehicles, checks, settings }
  var _pending = null;

  var TXT = {
    ar: {
      title: '🚗 فحص المركبة الأسبوعي لم يُسجَّل',
      body:  'لا يمكن التسجيل قبل إتمام فحص المركبة لهذا الأسبوع. الفحص يستغرق دقيقتين.',
      late1: 'متأخر منذ', day: 'يوم', days: 'أيام', today: 'مستحق اليوم',
      go:    'إجراء الفحص الآن', close: 'إغلاق',
      warn:  '⚠️ تذكير: فحص المركبة الأسبوعي لم يُسجَّل بعد',
      svcTitle: '🛢️ صيانة دورية متأخرة',
      svcBody:  'لا يمكن التسجيل قبل إجراء الصيانة المتأخرة وتسجيلها هنا.',
      oil: 'تغيير الزيت', shop: 'فحص الورشة',
      overBy: 'متأخر', km: 'كم', dueIn: 'اقترب — بقي',
      svcDone: '✅ تم التنفيذ — سجّله الآن', svcNotify: '📲 أبلغ الإدارة على واتساب',
      svcOdo: 'قراءة العداد الآن', svcPhoto: '📷 صورة الفاتورة (اختياري)', svcPhotoOk: '✅ الصورة جاهزة',
      svcSave: 'حفظ', svcBack: 'رجوع', svcSaving: '⏳ جارٍ الحفظ…', svcSaved: '✅ سُجّل — يمكنك المتابعة',
      svcNeedOdo: 'اكتب قراءة العداد', svcNeedPhoto: 'صورة الفاتورة إلزامية', svcOdoLess: 'القراءة أقل من الممشى المسجّل',
      svcWarn: '⚠️ اقترب موعد الصيانة: ',
      waMsg: 'تنبيه من نظام أطواد: صيانة متأخرة — '
    },
    en: {
      title: '🚗 Weekly vehicle check not recorded',
      body:  'You cannot record anything until this week\'s vehicle check is done. It takes two minutes.',
      late1: 'Late by', day: 'day', days: 'days', today: 'Due today',
      go:    'Do the check now', close: 'Close',
      warn:  '⚠️ Reminder: this week\'s vehicle check is not recorded yet',
      svcTitle: '🛢️ Overdue scheduled maintenance',
      svcBody:  'You cannot record anything until the overdue service is done and recorded here.',
      oil: 'Oil change', shop: 'Workshop check',
      overBy: 'overdue by', km: 'km', dueIn: 'due soon — ',
      svcDone: '✅ Done — record it now', svcNotify: '📲 Notify management on WhatsApp',
      svcOdo: 'Odometer reading now', svcPhoto: '📷 Receipt photo (optional)', svcPhotoOk: '✅ Photo ready',
      svcSave: 'Save', svcBack: 'Back', svcSaving: '⏳ Saving…', svcSaved: '✅ Recorded — you can continue',
      svcNeedOdo: 'Enter the odometer reading', svcNeedPhoto: 'Receipt photo is required', svcOdoLess: 'Reading is below the recorded odometer',
      svcWarn: '⚠️ Service due soon: ',
      waMsg: 'Atwad system alert: overdue service — '
    }
  };

  function num(x){ var n = Number(x); return isFinite(n) ? n : 0; }
  function esc(x){
    return String(x == null ? '' : x)
      .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }

  /* اليوم بتوقيت الرياض — الجوال قد يكون على توقيت آخر */
  function todayRiyadh(){
    try{
      return new Date(new Intl.DateTimeFormat('en-CA', { timeZone:'Asia/Riyadh',
        year:'numeric', month:'2-digit', day:'2-digit' }).format(new Date()));
    } catch(e){
      return new Date(Date.now() + 3 * 3600 * 1000);
    }
  }

  function weekStart(settings){
    var d = todayRiyadh();
    var due = num(settings && settings.dueDay);
    if(!(due >= 0 && due <= 6)) due = 6;
    var back = (d.getDay() - due + 7) % 7;
    return new Date(d.getTime() - back * 86400000);
  }

  function weekKey(settings){
    var st = weekStart(settings);
    var m = st.getMonth() + 1, dd = st.getDate();
    return st.getFullYear() + '-' + (m < 10 ? '0' + m : m) + '-' + (dd < 10 ? '0' + dd : dd);
  }

  function daysLate(settings){
    return Math.round((todayRiyadh() - weekStart(settings)) / 86400000);
  }

  function getDb(){
    if(window.db) return window.db;
    if(window.firebase && firebase.apps && firebase.apps.length) return firebase.database();
    return null;
  }

  /* تحميل الثلاث عقد مرة واحدة، مع تخزين قصير */
  function load(){
    if(_cache && (Date.now() - _cache.at) < CACHE_MS) return Promise.resolve(_cache);
    if(_pending) return _pending;
    var db = getDb();
    if(!db) return Promise.reject(new Error('no-db'));
    _pending = Promise.all([
      db.ref('vehicles').once('value'),
      db.ref('vehicleChecks').once('value'),
      db.ref('vehicleSettings').once('value')
    ]).then(function(res){
      _cache = {
        at: Date.now(),
        vehicles: res[0].val() || {},
        checks:   res[1].val() || {},
        settings: res[2].val() || {}
      };
      _pending = null;
      return _cache;
    }).catch(function(err){
      _pending = null;
      throw err;
    });
    return _pending;
  }

  /* المركبات المعنية: مركبة محددة، أو مركبات الفني (مطابقة driver)، أو الكل */
  function vehiclesFor(data, opts){
    var out = [];
    var list = data.vehicles || {};
    if(opts.vehicleId){
      if(list[opts.vehicleId] && list[opts.vehicleId].active !== false) out.push(opts.vehicleId);
      return out;
    }
    var who = String(opts.tech || '').trim();
    for(var id in list){
      if(!Object.prototype.hasOwnProperty.call(list, id)) continue;
      var v = list[id] || {};
      if(v.active === false) continue;
      var drv = String(v.driver || '');
      if(!who || !drv || drv.indexOf(who) !== -1) out.push(id);
    }
    return out;
  }

  /* الصيانة الدورية: الزيت كل oilKm، الورشة كل shopKm (إن سُجّل لها آخر مرة)
     over: متجاوز الموعد (يمنع)، due: اقترب (تنبيه) */
  function serviceFor(data, ids){
    var st = data.settings || {};
    var oilKm  = num(st.oilKm)  || 5000;
    var shopKm = num(st.shopKm) || 10000;
    var warnKm = num(st.warnKm) || 500;
    var over = [], due = [];
    for(var i = 0; i < ids.length; i++){
      var v = data.vehicles[ids[i]] || {};
      var odo = num(v.odometer);
      if(!odo) continue;
      var base = { id: ids[i], name: v.name || ids[i], plate: v.plate || '', odometer: odo };
      var oil = num(v.lastOilKm);
      if(oil){
        var leftOil = oilKm - (odo - oil);
        var o = { type:'oil', left:leftOil };
        for(var k in base){ if(Object.prototype.hasOwnProperty.call(base, k)) o[k] = base[k]; }
        if(leftOil <= 0) over.push(o); else if(leftOil <= warnKm) due.push(o);
      }
      var shop = num(v.lastShopKm);
      if(shop){
        var leftShop = shopKm - (odo - shop);
        var sh = { type:'shop', left:leftShop };
        for(var k2 in base){ if(Object.prototype.hasOwnProperty.call(base, k2)) sh[k2] = base[k2]; }
        if(leftShop <= 0) over.push(sh); else if(leftShop <= warnKm) due.push(sh);
      }
    }
    return { over: over, due: due };
  }

  /* النتيجة: { ok, mode, missing:[{id,name,plate}], weekKey, late, service:{over,due}, adminPhone } */
  function check(opts){
    opts = opts || {};
    return load().then(function(data){
      var wk = weekKey(data.settings);
      var ids = vehiclesFor(data, opts);
      var missing = [];
      for(var i = 0; i < ids.length; i++){
        var c = data.checks[ids[i]];
        if(!c || !c[wk]){
          var v = data.vehicles[ids[i]] || {};
          missing.push({ id: ids[i], name: v.name || ids[i], plate: v.plate || '' });
        }
      }
      var mode = (data.settings && data.settings.enforce) || 'notify';
      var svc = serviceFor(data, ids);
      return {
        ok: !missing.length && !svc.over.length,
        mode: mode,
        missing: missing,
        weekKey: wk,
        late: daysLate(data.settings),
        service: svc,
        adminPhone: String((data.settings && data.settings.adminPhone) || '').replace(/[^0-9]/g, '')
      };
    });
  }

  /* ===== النافذة ===== */
  function ensureStyle(){
    if(document.getElementById('vehGateStyle')) return;
    var st = document.createElement('style');
    st.id = 'vehGateStyle';
    st.textContent =
      '#vehGateOv{position:fixed;inset:0;background:rgba(15,23,42,.6);z-index:99999;display:flex;align-items:center;justify-content:center;padding:16px;font-family:Tajawal,Cairo,system-ui,sans-serif;}' +
      '#vehGateBox{background:#fff;border-radius:16px;max-width:420px;width:100%;padding:20px 18px;box-shadow:0 20px 50px rgba(0,0,0,.3);text-align:center;}' +
      '#vehGateBox h3{margin:0 0 8px;font-size:18px;color:#B91C1C;}' +
      '#vehGateBox p{margin:0 0 12px;font-size:14px;color:#334155;line-height:1.7;}' +
      '#vehGateBox .vg-veh{background:#FFF1F2;border:1.5px solid #FCA5A5;border-radius:10px;padding:8px 10px;margin:6px 0;font-size:13px;font-weight:800;color:#7F1D1D;}' +
      '#vehGateBox .vg-go{display:block;width:100%;box-sizing:border-box;margin-top:14px;padding:13px;border:none;border-radius:12px;background:#047857;color:#fff;font-size:15px;font-weight:900;text-decoration:none;cursor:pointer;font-family:inherit;}' +
      '#vehGateBox .vg-x{margin-top:8px;background:none;border:none;color:#64748B;font-size:13px;cursor:pointer;font-family:inherit;}' +
      '#vehGateBox .vg-sec{margin-top:14px;padding-top:12px;border-top:1px dashed #E2E8F0;}' +
      '#vehGateBox .vg-svc{background:#FFF7ED;border:1.5px solid #FDBA74;border-radius:10px;padding:8px 10px;margin:6px 0;font-size:13px;font-weight:800;color:#9A3412;text-align:start;}' +
      '#vehGateBox .vg-svc small{display:block;font-weight:600;color:#C2410C;margin-top:2px;}' +
      '#vehGateBox .vg-btn2{display:block;width:100%;box-sizing:border-box;margin-top:8px;padding:11px;border:1.5px solid #047857;border-radius:12px;background:#fff;color:#047857;font-size:14px;font-weight:800;cursor:pointer;font-family:inherit;text-decoration:none;}' +
      '#vehGateBox .vg-btn2.wa{border-color:#25D366;color:#128C7E;}' +
      '#vehGateBox .vg-form{text-align:start;margin-top:10px;}' +
      '#vehGateBox .vg-form label{display:block;font-size:12px;font-weight:700;color:#334155;margin:8px 0 4px;}' +
      '#vehGateBox .vg-form input[type=number]{width:100%;box-sizing:border-box;padding:10px;border:1.5px solid #CBD5E1;border-radius:10px;font-size:16px;font-family:inherit;}' +
      '#vehGateBox .vg-cam{display:block;padding:10px;border:1.5px dashed #94A3B8;border-radius:10px;text-align:center;font-size:13px;font-weight:700;color:#475569;cursor:pointer;}' +
      '#vehGateBox .vg-cam.has{border-style:solid;border-color:#10B981;color:#047857;background:#ECFDF5;}' +
      '#vehGateBox .vg-cam input{display:none;}' +
      '#vehGateBox .vg-thumb{display:none;width:100%;max-height:160px;object-fit:cover;border-radius:10px;margin-top:6px;}' +
      '#vehGateBox .vg-thumb.show{display:block;}' +
      '#vehGateBox .vg-msg{font-size:12px;font-weight:700;margin-top:8px;min-height:16px;}' +
      '#vehGateBox .vg-msg.bad{color:#B91C1C;}' +
      '#vehGateBox .vg-msg.ok{color:#047857;}';
    document.head.appendChild(st);
  }

  function fmtLeft(x, item){
    var n = Math.abs(Math.round(item.left));
    return item.left <= 0
      ? (x.overBy + ' ' + n.toLocaleString('en-US') + ' ' + x.km)
      : (x.dueIn + ' ' + n.toLocaleString('en-US') + ' ' + x.km);
  }

  function waLink(phone, text){
    return 'https://wa.me/' + phone + '?text=' + encodeURIComponent(text);
  }

  /* الفاتورة تُصغَّر مثل صور الفحص: 760px وجودة 0.55 → تحت حدّ القاعدة */
  function shrink(file, cb, onErr){
    var reader = new FileReader();
    reader.onload = function(ev){
      var img = new Image();
      img.onload = function(){
        var MAX = 760, w = img.width, h = img.height;
        if(w > h && w > MAX){ h = Math.round(h * MAX / w); w = MAX; }
        else if(h >= w && h > MAX){ w = Math.round(w * MAX / h); h = MAX; }
        var cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        cv.getContext('2d').drawImage(img, 0, 0, w, h);
        cb(cv.toDataURL('image/jpeg', 0.55));
      };
      img.onerror = onErr;
      img.src = ev.target.result;
    };
    reader.onerror = onErr;
    reader.readAsDataURL(file);
  }

  function todayStr(){
    var d = todayRiyadh();
    var m = d.getMonth() + 1, dd = d.getDate();
    return d.getFullYear() + '-' + (m < 10 ? '0' + m : m) + '-' + (dd < 10 ? '0' + dd : dd);
  }

  /* نافذة واحدة لكل ما يمنع: الفحص الأسبوعي الناقص + الصيانة المتجاوزة.
     resolve(true) عند زوال المانع من داخل النافذة، resolve(false) عند الإغلاق. */
  function showModal(res, lang, opts, resolve){
    ensureStyle();
    var x = TXT[lang === 'en' ? 'en' : 'ar'];
    var old = document.getElementById('vehGateOv');
    if(old && old.parentNode) old.parentNode.removeChild(old);

    var html = '<div id="vehGateBox">';

    if(res.missing.length){
      var lateTxt = res.late >= 1
        ? (x.late1 + ' ' + res.late + ' ' + (res.late === 1 ? x.day : x.days))
        : x.today;
      html += '<h3>' + esc(x.title) + '</h3><p>' + esc(x.body) + '</p>';
      for(var i = 0; i < res.missing.length; i++){
        var m = res.missing[i];
        html += '<div class="vg-veh">' + esc(m.name) + (m.plate ? ' · ' + esc(m.plate) : '') + ' — ' + esc(lateTxt) + '</div>';
      }
      html += '<a class="vg-go" href="' + CHECK_URL + '" target="_blank" rel="noopener">' + esc(x.go) + '</a>';
    }

    var over = (res.service && res.service.over) || [];
    if(over.length){
      html += '<div class="' + (res.missing.length ? 'vg-sec' : '') + '">' +
        '<h3>' + esc(x.svcTitle) + '</h3><p>' + esc(x.svcBody) + '</p>';
      var waLines = [];
      for(var j = 0; j < over.length; j++){
        var it = over[j];
        html += '<div class="vg-svc">' + esc(x[it.type]) + ' — ' + esc(it.name) + (it.plate ? ' · ' + esc(it.plate) : '') +
          '<small>' + esc(fmtLeft(x, it)) + '</small></div>';
        waLines.push(x[it.type] + ' ' + it.name + (it.plate ? ' ' + it.plate : '') + ' (' + fmtLeft(x, it) + ')');
      }
      html += '<button type="button" class="vg-btn2" id="vgSvcDone">' + esc(x.svcDone) + '</button>';
      if(res.adminPhone){
        html += '<a class="vg-btn2 wa" target="_blank" rel="noopener" href="' +
          waLink(res.adminPhone, x.waMsg + waLines.join(' / ') + (opts.tech ? ' — ' + opts.tech : '')) + '">' + esc(x.svcNotify) + '</a>';
      }
      html += '<div id="vgSvcForm" class="vg-form" style="display:none;"></div></div>';
    }

    html += '<button class="vg-x" type="button">' + esc(x.close) + '</button></div>';

    var ov = document.createElement('div');
    ov.id = 'vehGateOv';
    ov.setAttribute('dir', lang === 'en' ? 'ltr' : 'rtl');
    ov.innerHTML = html;
    document.body.appendChild(ov);

    function closeOv(){ if(ov.parentNode) ov.parentNode.removeChild(ov); }
    ov.querySelector('.vg-x').addEventListener('click', function(){
      closeOv();
      _cache = null;   // عند العودة يُعاد الفحص من القاعدة لا من الذاكرة
      if(resolve) resolve(false);
    });

    var doneBtn = document.getElementById('vgSvcDone');
    if(doneBtn){
      doneBtn.addEventListener('click', function(){
        doneBtn.style.display = 'none';
        renderServiceForm(over, x, opts, function(){
          // بعد الحفظ: يُعاد الفحص؛ إن زال كل مانع تُغلق النافذة ويُسمح بالتسجيل
          _cache = null;
          check(opts).then(function(r2){
            if(r2.ok){ closeOv(); if(resolve) resolve(true); }
            else { showModal(r2, lang, opts, resolve); }
          }).catch(function(){ closeOv(); if(resolve) resolve(true); });
        });
      });
    }
  }

  /* نموذج تسجيل الصيانة المنفّذة: مركبة واحدة أو أكثر، لكل بند عداد + فاتورة */
  function renderServiceForm(over, x, opts, onSaved){
    var box = document.getElementById('vgSvcForm');
    if(!box) return;
    var h = '';
    for(var i = 0; i < over.length; i++){
      var it = over[i];
      h += '<div class="vg-svc" data-i="' + i + '">' + esc(x[it.type]) + ' — ' + esc(it.name) + '</div>' +
        '<label>' + esc(x.svcOdo) + '</label>' +
        '<input type="number" inputmode="numeric" id="vgOdo' + i + '" value="' + it.odometer + '">' +
        '<label class="vg-cam" id="vgCam' + i + '"><span id="vgCamTxt' + i + '">' + esc(x.svcPhoto) + '</span>' +
        '<input type="file" accept="image/*" capture="environment" data-i="' + i + '"></label>' +
        '<img class="vg-thumb" id="vgThumb' + i + '" alt="">';
    }
    h += '<div class="vg-msg" id="vgMsg"></div>' +
      '<button type="button" class="vg-go" id="vgSave">' + esc(x.svcSave) + '</button>';
    box.innerHTML = h;
    box.style.display = '';

    var photos = {};
    var inputs = box.querySelectorAll('input[type=file]');
    for(var f = 0; f < inputs.length; f++){
      inputs[f].addEventListener('change', function(ev){
        var idx = ev.target.getAttribute('data-i');
        var file = ev.target.files && ev.target.files[0];
        if(!file) return;
        shrink(file, function(data){
          photos[idx] = data;
          var th = document.getElementById('vgThumb' + idx);
          if(th){ th.src = data; th.className = 'vg-thumb show'; }
          var cam = document.getElementById('vgCam' + idx);
          if(cam) cam.classList.add('has');
          var tx = document.getElementById('vgCamTxt' + idx);
          if(tx) tx.textContent = x.svcPhotoOk;
        }, function(){
          setMsg(x.svcNeedPhoto, 'bad');
        });
      });
    }

    function setMsg(t, cls){
      var m = document.getElementById('vgMsg');
      if(m){ m.textContent = t; m.className = 'vg-msg ' + (cls || ''); }
    }

    document.getElementById('vgSave').addEventListener('click', function(){
      var db = getDb();
      if(!db) return;
      var date = todayStr();
      var by = String(opts.tech || '').trim().slice(0, 8);
      var updates = {}, photoUpdates = {};
      for(var i = 0; i < over.length; i++){
        var it = over[i];
        var odo = num((document.getElementById('vgOdo' + i) || {}).value);
        if(odo <= 0){ setMsg(x.svcNeedOdo + ' — ' + it.name, 'bad'); return; }
        if(odo < it.odometer - 50){ setMsg(x.svcOdoLess + ' (' + it.name + ')', 'bad'); return; }
        var base = 'vehicles/' + it.id + '/';
        if(it.type === 'oil'){
          updates[base + 'lastOilKm'] = odo;
          updates[base + 'lastOilDate'] = date + (by ? '·' + by : '');
        } else {
          updates[base + 'lastShopKm'] = odo;
          updates[base + 'lastShopDate'] = date + (by ? '·' + by : '');
        }
        if(odo > it.odometer) updates[base + 'odometer'] = odo;
        if(photos[i]) photoUpdates['vehicleCheckPhotos/' + it.id + '/' + date + '/' + (it.type === 'oil' ? 'oilReceipt' : 'shopReceipt')] = photos[i];
      }
      var btn = this;
      btn.disabled = true; btn.textContent = x.svcSaving;
      setMsg(x.svcSaving, '');
      db.ref().update(updates).then(function(){
        if(!Object.keys(photoUpdates).length) return;
        return db.ref().update(photoUpdates).catch(function(perr){
          console.warn('AtwadVehGate: تعذّر رفع صورة الفاتورة —', perr && perr.message ? perr.message : perr);
        });
      }).then(function(){
        setMsg(x.svcSaved, 'ok');
        if(onSaved) onSaved();
      }).catch(function(err){
        btn.disabled = false; btn.textContent = x.svcSave;
        setMsg((err && err.message) ? err.message : String(err), 'bad');
      });
    });
  }

  function toast(msg){
    if(typeof window.showToast === 'function'){ window.showToast(msg); return; }
    if(typeof window.warnBox === 'function'){ window.warnBox(msg); return; }
    console.warn(msg);
  }

  /*
   * guard: يعيد Promise<boolean>
   *   true  → اسمح بالتسجيل (فوراً، أو بعد أن أزال الفني المانع من داخل النافذة)
   *   false → مُنع وأُغلقت النافذة بلا حل
   */
  function guard(opts){
    opts = opts || {};
    var lang = opts.lang || window.LANG || window.lang || 'ar';
    return check(opts).then(function(res){
      var x = TXT[lang === 'en' ? 'en' : 'ar'];
      if(res.service && res.service.due && res.service.due.length){
        var parts = [];
        for(var i = 0; i < res.service.due.length; i++){
          var d = res.service.due[i];
          parts.push(x[d.type] + ' ' + d.name + ' (' + fmtLeft(x, d) + ')');
        }
        toast(x.svcWarn + parts.join(' / '));
      }
      if(res.ok) return true;
      if(res.mode === 'block'){
        return new Promise(function(resolve){ showModal(res, lang, opts, resolve); });
      }
      if(res.missing.length) toast(x.warn);
      if(res.service && res.service.over && res.service.over.length){
        var p2 = [];
        for(var j = 0; j < res.service.over.length; j++){
          var o = res.service.over[j];
          p2.push(x[o.type] + ' ' + o.name + ' (' + fmtLeft(x, o) + ')');
        }
        toast('⛔ ' + p2.join(' / '));
      }
      return true;
    }).catch(function(err){
      console.warn('AtwadVehGate: تعذّر التحقق، سُمح بالتسجيل —', err && err.message ? err.message : err);
      return true;
    });
  }

  /* شريط حالة للصفحات: يُظهر ما اقترب أو تجاوز، وزر يفتح نافذة التسجيل */
  function banner(el, opts){
    if(!el) return Promise.resolve();
    opts = opts || {};
    var lang = opts.lang || window.LANG || window.lang || 'ar';
    var x = TXT[lang === 'en' ? 'en' : 'ar'];
    return check(opts).then(function(res){
      var over = (res.service && res.service.over) || [];
      var due  = (res.service && res.service.due)  || [];
      if(!over.length && !due.length){ el.innerHTML = ''; el.style.display = 'none'; return; }
      var h = '';
      for(var i = 0; i < over.length; i++){
        h += '<div style="background:#FEE2E2;border:1.5px solid #FCA5A5;border-radius:12px;padding:10px 12px;margin-bottom:8px;color:#991B1B;font-weight:800;font-size:13px;">⛔ ' +
          esc(x[over[i].type]) + ' — ' + esc(over[i].name) + ' · ' + esc(fmtLeft(x, over[i])) + '</div>';
      }
      for(var k = 0; k < due.length; k++){
        h += '<div style="background:#FFEDD5;border:1.5px solid #FDBA74;border-radius:12px;padding:10px 12px;margin-bottom:8px;color:#9A3412;font-weight:800;font-size:13px;">⚠️ ' +
          esc(x[due[k].type]) + ' — ' + esc(due[k].name) + ' · ' + esc(fmtLeft(x, due[k])) + '</div>';
      }
      if(over.length){
        h += '<button type="button" id="vgBannerBtn" style="width:100%;padding:11px;border:none;border-radius:12px;background:#B91C1C;color:#fff;font-weight:900;font-size:14px;font-family:inherit;cursor:pointer;">' + esc(x.svcDone) + '</button>';
      }
      el.innerHTML = h; el.style.display = '';
      var b = document.getElementById('vgBannerBtn');
      if(b){
        b.addEventListener('click', function(){
          showModal({ missing: [], service: { over: over, due: due }, late: 0, adminPhone: res.adminPhone }, lang, opts, function(){
            _cache = null;
            banner(el, opts);
          });
        });
      }
    }).catch(function(err){ console.warn('AtwadVehGate banner:', err && err.message ? err.message : err); });
  }

  window.AtwadVehGate = { check: check, guard: guard, banner: banner, weekKey: weekKey, reset: function(){ _cache = null; } };
})();
