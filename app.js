import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, signInWithEmailAndPassword, signOut, createUserWithEmailAndPassword, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore, collection, doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc, query, orderBy, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

/* ضع بيانات مشروع Firebase هنا من Project settings > Your apps */
const firebaseConfig = {
  apiKey: "AIzaSyBam739wVt2XYxHXUHFJEccmfTNuFDPeTo",
  authDomain: "leavemanagment-app.firebaseapp.com",
  projectId: "leavemanagment-app",
  storageBucket: "leavemanagment-app.firebasestorage.app",
  messagingSenderId: "824370663121",
  appId: "1:824370663121:web:f214e56777f88986113ff0"
};
const app = initializeApp(firebaseConfig), auth = getAuth(app), db = getFirestore(app);
const secondaryApp = initializeApp(firebaseConfig, "employeeCreator"), secondaryAuth = getAuth(secondaryApp);
const $ = id => document.getElementById(id);
let me=null, users=[], branches=[], requests=[], settings={company:{day:3,week:8,month:15,quarter:35,half:60,year:100},branch:{}};
const today=()=>new Date().toISOString().slice(0,10), fmt=d=>{let x=new Date(d+"T00:00:00");return `${x.getFullYear()}/${String(x.getMonth()+1).padStart(2,"0")}/${String(x.getDate()).padStart(2,"0")}`};
function toast(s){$("toast").textContent=s;$("toast").classList.add("show");setTimeout(()=>$("toast").classList.remove("show"),3000)}
function show(id){$(id).classList.remove("hidden")} function hide(id){$(id).classList.add("hidden")}
function isAdmin(){return me?.role==="admin"}
function status(s){return `<span class="pill ${s}">${s==="approved"?"مقبولة":s==="rejected"?"مرفوضة":"قيد المراجعة"}</span>`}
function esc(s=""){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
async function loadAll(){
 const [u,b,r,st]=await Promise.all([getDocs(collection(db,"users")),getDocs(collection(db,"branches")),getDocs(query(collection(db,"requests"),orderBy("createdAt","desc"))),getDoc(doc(db,"settings","policy"))]);
 users=u.docs.map(x=>({uid:x.id,...x.data()}));branches=b.docs.map(x=>({id:x.id,...x.data()}));requests=r.docs.map(x=>({id:x.id,...x.data()}));if(st.exists())settings=st.data();
 renderAll();
}
function renderAll(){
 $("userlabel").textContent=`${me.name} • ${me.branchName||"الإدارة"}`;document.querySelectorAll(".admin-only").forEach(x=>x.classList.toggle("hidden",!isAdmin()));
 $("employeeCount").textContent=users.filter(x=>x.active!==false&&x.role!=="admin").length;
 $("pendingCount").textContent=requests.filter(x=>x.status==="pending").length;
 $("todayCount").textContent=requests.filter(x=>x.status==="approved"&&x.startDate<=today()&&x.endDate>=today()).length;
 const m=today().slice(0,7);$("monthCount").textContent=requests.filter(x=>x.status==="approved"&&x.startDate.slice(0,7)===m).length;
 const upcoming=requests.filter(x=>x.status==="approved"&&x.endDate>=today()).sort((a,b)=>a.startDate.localeCompare(b.startDate)).slice(0,7);
 $("upcoming").innerHTML = upcoming.length
    ? `<div class="upcoming-list">
        ${upcoming.map(x => `
          <div class="upcoming-item">
            <div class="upcoming-person">
              <b>${esc(x.ownerName)}</b>
              <span>${esc(x.branchName)}</span>
            </div>
            <div class="upcoming-dates">
              <span><i>من</i> ${fmt(x.startDate)}</span>
              <span><i>إلى</i> ${fmt(x.endDate)}</span>
            </div>
          </div>
        `).join("")}
      </div>`
    : '<p class="muted">لا توجد إجازات قادمة</p>';
 $("branchSummary").innerHTML = branches.length
    ? branches.map(b => {
        const n = requests.filter(x =>
          x.status === "approved" &&
          x.branchId === b.id &&
          x.startDate <= today() &&
          x.endDate >= today()
        ).length;
        return `<div class="branch-card">
          <span class="branch-name">${esc(b.name)}</span>
          <span class="branch-count">${n} في إجازة اليوم</span>
        </div>`;
      }).join("")
    : '<p class="muted">لا توجد فروع مضافة</p>';
 fillBranches();renderRequests();renderEmployees();renderCalendar();renderHistory();renderLimits();
}
function table(headers,rows){if(!rows.length)return '<p class="muted">لا توجد بيانات لعرضها</p>';return `<table><thead><tr>${headers.map(h=>`<th>${h}</th>`).join("")}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(c=>`<td>${c??""}</td>`).join("")}</tr>`).join("")}</tbody></table>`}
function fillBranches(){["calBranch","requestBranch","empBranch"].forEach(id=>{let el=$(id);if(!el)return;let val=el.value;el.innerHTML=(id==="empBranch"?"":'<option value="">كل الفروع</option>')+branches.map(b=>`<option value="${b.id}">${esc(b.name)}</option>`).join("");el.value=val})}
function renderRequests(){let f=$("requestFilter").value,b=$("requestBranch").value;let arr=requests.filter(x=>(isAdmin()||x.ownerUid===me.uid)&&(f==="all"||x.status===f)&&(!b||x.branchId===b));$("requestList").innerHTML=table(["الموظف","الفرع","النوع","الفترة","الحالة","الإجراء"],arr.map(x=>[esc(x.ownerName),esc(x.branchName),esc(x.type),`${fmt(x.startDate)}<br>${fmt(x.endDate)}`,status(x.status),isAdmin()&&x.status==="pending"?`<div class="actions"><button class="smallbtn primary" data-act="approve" data-id="${x.id}">موافقة</button><button class="smallbtn secondary" data-act="reject" data-id="${x.id}">رفض</button></div>`:esc(x.decisionNote||"—")]))}
function renderEmployees(){if(!isAdmin())return;$("branchList").innerHTML=branches.map(b=>`<div class="branchrow"><span>${esc(b.name)}</span><button class="smallbtn secondary" data-delbranch="${b.id}">حذف</button></div>`).join("");$("employeeList").innerHTML=table(["الاسم","البريد","الفرع","المسمى","الحالة"],users.filter(x=>x.role!=="admin").map(x=>[esc(x.name),esc(x.email),esc(x.branchName),esc(x.title||"—"),x.active===false?"موقوف":"نشط"]))}
function renderCalendar(){let month=$("calMonth").value||today().slice(0,7);$("calMonth").value=month;let [y,m]=month.split("-").map(Number),first=new Date(y,m-1,1),days=new Date(y,m,0).getDate(),start=(first.getDay()+6)%7,branch=$("calBranch").value;let names=["الاثنين","الثلاثاء","الأربعاء","الخميس","الجمعة","السبت","الأحد"];let html=names.map(n=>`<div class="day dayhead">${n}</div>`).join("");for(let i=0;i<start;i++)html+='<div class="day"></div>';for(let d=1;d<=days;d++){let ds=`${y}-${String(m).padStart(2,"0")}-${String(d).padStart(2,"0")}`;let ev=requests.filter(x=>(x.status==="approved"||x.status==="pending")&&x.startDate<=ds&&x.endDate>=ds&&(!branch||x.branchId===branch));html+=`<div class="day"><div class="daynum">${d}</div>${ev.slice(0,3).map(x=>`<span class="event ${x.status==="pending"?"wait":""}" title="${esc(x.ownerName)}">${esc(x.ownerName)}</span>`).join("")}${ev.length>3?`<small>+${ev.length-3}</small>`:""}</div>`}$("calendarGrid").innerHTML=html}
function renderHistory(){let p=$("reportPeriod").value,now=new Date(),start=new Date(now);if(p==="month")start.setDate(1);if(p==="quarter"){start.setMonth(Math.floor(now.getMonth()/3)*3,1)}if(p==="half"){start.setMonth(now.getMonth()<6?0:6,1)}if(p==="year")start.setMonth(0,1);let s=start.toISOString().slice(0,10),arr=requests.filter(x=>x.startDate>=s);$("historyList").innerHTML=table(["الموظف","الفرع","النوع","من","إلى","الحالة","قرار المدير"],arr.map(x=>[esc(x.ownerName),esc(x.branchName),esc(x.type),fmt(x.startDate),fmt(x.endDate),status(x.status),esc(x.decisionNote||"—")]))}
function renderLimits(){if(!isAdmin())return;let c=settings.company||{};["day","week","month","quarter","half","year"].forEach(k=>$("co"+k[0].toUpperCase()+k.slice(1)).value=c[k]??0);$("branchLimits").innerHTML=branches.map(b=>{let l=(settings.branch||{})[b.id]||{};return `<div class="limitrow"><strong>${esc(b.name)}</strong>${["day","week","month","quarter","half","year"].map(k=>`<label><span>${{day:"يومي",week:"أسبوعي",month:"شهري",quarter:"3 شهور",half:"6 شهور",year:"سنوي"}[k]}</span><input type="number" min="0" data-limit-branch="${b.id}" data-limit-key="${k}" value="${l[k]??0}"></label>`).join("")}</div>`}).join("")}
function openRequest(){show("requestModal");$("startDate").min=today();$("endDate").min=today();$("availability").textContent="اختر التواريخ لعرض الإجازات المتداخلة. الطلب المقدم من الموظف يحتاج موافقة المدير.";let sel=$("targetEmployee");if(isAdmin()){sel.innerHTML=users.filter(u=>u.role!=="admin"&&u.active!==false).map(u=>`<option value="${u.uid}">${esc(u.name)} - ${esc(u.branchName)}</option>`).join("");show("managerTarget")}else{hide("managerTarget")}}
function overlaps(a,b,c,d){return a<=d&&c<=b}
function capacityCheck(branchId,start,end){let issues=[];let periods=[["day",1],["week",7],["month",30],["quarter",90],["half",180],["year",365]];for(let day=new Date(start+"T00:00:00");day<=new Date(end+"T00:00:00");day.setDate(day.getDate()+1)){let ds=day.toISOString().slice(0,10);for(let [key,len] of periods){let periodStart=new Date(day);periodStart.setDate(periodStart.getDate()-(key==="week"?((periodStart.getDay()+6)%7):0));if(key==="month")periodStart.setDate(1);if(key==="quarter")periodStart=new Date(periodStart.getFullYear(),Math.floor(periodStart.getMonth()/3)*3,1);if(key==="half")periodStart=new Date(periodStart.getFullYear(),periodStart.getMonth()<6?0:6,1);if(key==="year")periodStart=new Date(periodStart.getFullYear(),0,1);let periodEnd=new Date(periodStart);if(key==="day"){}else if(key==="week")periodEnd.setDate(periodEnd.getDate()+6);else if(key==="month")periodEnd=new Date(periodStart.getFullYear(),periodStart.getMonth()+1,0);else if(key==="quarter")periodEnd.setMonth(periodEnd.getMonth()+3,0);else if(key==="half")periodEnd.setMonth(periodEnd.getMonth()+6,0);else periodEnd.setFullYear(periodEnd.getFullYear()+1,0);let ps=periodStart.toISOString().slice(0,10),pe=periodEnd.toISOString().slice(0,10);let count=requests.filter(x=>x.status==="approved"&&overlaps(x.startDate,x.endDate,ps,pe)).length;let bc=requests.filter(x=>x.status==="approved"&&x.branchId===branchId&&overlaps(x.startDate,x.endDate,ps,pe)).length;let co=settings.company?.[key]??999999,br=settings.branch?.[branchId]?.[key]??0;if(co>0&&count>=co)issues.push(`تم بلوغ حد الشركة (${key})`);if(br>0&&bc>=br)issues.push(`تم بلوغ حد الفرع (${key})`);}}return [...new Set(issues)]}
$("loginBtn").onclick=async()=>{try{await signInWithEmailAndPassword(auth,$("email").value,$("password").value)}catch(e){$("loginMsg").textContent="تعذر تسجيل الدخول: "+e.message}};
$("logout").onclick=()=>signOut(auth);
onAuthStateChanged(auth,async user=>{if(!user){me=null;show("login");hide("app");hide("userbar");return}try{let d=await getDoc(doc(db,"users",user.uid));if(!d.exists()||d.data().active===false)throw Error("الحساب غير مفعّل. راجع مدير النظام.");me={uid:user.uid,...d.data()};hide("login");show("app");show("userbar");await loadAll()}catch(e){$("loginMsg").textContent=e.message;await signOut(auth)}});
document.querySelectorAll(".tab").forEach(b=>b.onclick=()=>{document.querySelectorAll(".tab,.panel").forEach(x=>x.classList.remove("active"));b.classList.add("active");$(b.dataset.tab).classList.add("active")});
$("quickRequest").onclick=$("newRequest").onclick=openRequest;$("closeModal").onclick=()=>hide("requestModal");
$("requestForm").onsubmit=async e=>{e.preventDefault();let s=$("startDate").value,en=$("endDate").value;if(en<s)return toast("تاريخ النهاية يجب أن يكون بعد البداية");let target=isAdmin()?users.find(u=>u.uid===$("targetEmployee").value):me;if(!target)return toast("اختر الموظف");let branchId=target.branchId,branch=branches.find(x=>x.id===branchId);let issue=capacityCheck(branchId,s,en);if(issue.length)toast("تنبيه: "+issue.join("، ")+" وسيحتاج الطلب لمراجعة المدير");try{await addDoc(collection(db,"requests"),{ownerUid:target.uid,ownerName:target.name,branchId,branchName:branch?.name||target.branchName||"",type:$("leaveType").value,startDate:s,endDate:en,reason:$("reason").value,status:isAdmin()?"approved":"pending",createdAt:serverTimestamp(),decisionNote:isAdmin()?"تسجيل مباشر بواسطة المدير":"",decidedBy:isAdmin()?me.name:"",decidedAt:isAdmin()?serverTimestamp():null,createdBy:me.uid});hide("requestModal");e.target.reset();await loadAll();toast("تم إرسال طلب الإجازة")}catch(err){toast("تعذر إرسال الطلب: "+err.message)}};
$("requestList").onclick=async e=>{let b=e.target.closest("[data-act]");if(!b)return;let x=requests.find(r=>r.id===b.dataset.id);if(!x)return;let note="";if(b.dataset.act==="reject"){note=prompt("اكتب سبب رفض الطلب:")??null;if(note===null)return}if(b.dataset.act==="approve"){let issue=capacityCheck(x.branchId,x.startDate,x.endDate);if(issue.length&&!confirm("تجاوز محتمل للحدود: "+issue.join("، ")+"\nهل تريد الاستمرار؟"))return}await updateDoc(doc(db,"requests",x.id),{status:b.dataset.act==="approve"?"approved":"rejected",decisionNote:note,decidedBy:me.name,decidedAt:serverTimestamp()});await loadAll();toast("تم تحديث حالة الطلب")};
$("employeeForm").onsubmit=async e=>{e.preventDefault();try{let cred=await createUserWithEmailAndPassword(secondaryAuth,$("empEmail").value,$("empPass").value);let b=branches.find(x=>x.id===$("empBranch").value);await setDoc(doc(db,"users",cred.user.uid),{name:$("empName").value,email:$("empEmail").value,branchId:b.id,branchName:b.name,title:$("empTitle").value,role:"employee",active:true,createdAt:serverTimestamp()});await signOut(secondaryAuth);await loadAll();toast("تم إنشاء حساب الموظف بنجاح");e.target.reset()}catch(err){toast("تعذر إنشاء الحساب: "+err.message)}};
$("branchForm").onsubmit=async e=>{e.preventDefault();await addDoc(collection(db,"branches"),{name:$("branchName").value,createdAt:serverTimestamp()});e.target.reset();await loadAll();toast("تمت إضافة الفرع")};
$("branchList").onclick=async e=>{let b=e.target.closest("[data-delbranch]");if(!b)return;let used=users.some(u=>u.branchId===b.dataset.delbranch);if(used)return toast("لا يمكن حذف فرع مرتبط بموظفين");if(confirm("حذف الفرع؟")){await deleteDoc(doc(db,"branches",b.dataset.delbranch));await loadAll()}};
$("limitsForm").onsubmit=async e=>{e.preventDefault();let company={};["day","week","month","quarter","half","year"].forEach(k=>company[k]=Number($("co"+k[0].toUpperCase()+k.slice(1)).value));let branch={};document.querySelectorAll("[data-limit-branch]").forEach(i=>{branch[i.dataset.limitBranch]??={};branch[i.dataset.limitBranch][i.dataset.limitKey]=Number(i.value)});await setDoc(doc(db,"settings","policy"),{company,branch});await loadAll();toast("تم حفظ سياسة الإجازات")};
["requestFilter","requestBranch"].forEach(id=>$(id).onchange=renderRequests);["calMonth","calBranch"].forEach(id=>$(id).onchange=renderCalendar);$("reportPeriod").onchange=renderHistory;
$("exportCsv").onclick=()=>{let rows=[["الموظف","الفرع","النوع","من","إلى","الحالة","قرار المدير"],...requests.map(x=>[x.ownerName,x.branchName,x.type,fmt(x.startDate),fmt(x.endDate),x.status,x.decisionNote||""])];let csv="\uFEFF"+rows.map(r=>r.map(v=>'"'+String(v??"").replace(/"/g,'""')+'"').join(",")).join("\n");let a=document.createElement("a");a.href=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));a.download="leave-report.csv";a.click();URL.revokeObjectURL(a.href)};
