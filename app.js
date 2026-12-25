(() => {
const LEGACY_KEY="my-earnings-v1", PREVIOUS_KEY="my-earnings-v2", KEY="my-earnings-v3", $=id=>document.getElementById(id), months=["январь","февраль","март","апрель","май","июнь","июль","август","сентябрь","октябрь","ноябрь","декабрь"], today=new Date();
let initial=loadState(), entries=initial.entries, payments=initial.payments;
let view=new Date(today.getFullYear(),today.getMonth(),1), selected=key(today);
function key(d){return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0")}
function date(s){let p=s.split("-").map(Number);return new Date(p[0],p[1]-1,p[2])}
function money(n){return new Intl.NumberFormat("ru-RU",{maximumFractionDigits:2}).format(n)+" ₽"}
function calendarAmount(n){if(n>=1000){let value=(n/1000).toFixed(1).replace(/\.0$/,"").replace(".",",");return value+"к ₽"}return money(n)}
function longDate(s){return new Intl.DateTimeFormat("ru-RU",{day:"numeric",month:"long",year:"numeric"}).format(date(s))}
// Store money as whole kopecks for payment calculations. Preserve old paid flags.
function cents(value){return Math.round(Number(value)*100)}
function fromCents(value){return value/100}
function moneyCents(value){return money(fromCents(value))}
function entryTotal(e){return cents(e.amount)+cents(e.taxi??0)}
function paidCents(e){
  const total=entryTotal(e);
  return Number.isSafeInteger(e.paidCents)?Math.max(0,Math.min(total,e.paidCents)):(e.paid===true?total:0);
}
function withPaid(e,value){
  const paid=Math.max(0,Math.min(entryTotal(e),value));
  return {...e,paidCents:paid,paid:paid===entryTotal(e)};
}
function debtCents(e){return entryTotal(e)-paidCents(e)}
// Payments cover earnings before taxi within each order.
function debtWithoutTaxi(e){return Math.max(0,cents(e.amount)-paidCents(e))}
function totalDebt(list=entries){return list.reduce((sum,e)=>sum+debtCents(e),0)}
function totalPayments(list=payments){return list.reduce((sum,p)=>sum+p.amountCents,0)}
function validDate(s){
  if(typeof s!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;
  const dt=date(s);
  return !isNaN(dt.getTime())&&key(dt)===s;
}
function newId(){
  return typeof crypto!=="undefined"&&typeof crypto.randomUUID==="function"?crypto.randomUUID():Date.now()+"-"+Math.random().toString(36).slice(2);
}
function allocationsOf(payment){return Array.isArray(payment.allocations)?payment.allocations:[]}
function allocatedTotal(payment){return allocationsOf(payment).reduce((sum,a)=>sum+a.amountCents,0)}
function attributedAmounts(receipts){
  const byEntry=new Map();
  for(const p of receipts)for(const a of allocationsOf(p))byEntry.set(String(a.entryId),(byEntry.get(String(a.entryId))||0)+a.amountCents);
  return byEntry;
}
function attributedTo(id,receipts=payments){return attributedAmounts(receipts).get(String(id))||0}
function readLegacyOrders(){
  try{const raw=JSON.parse(localStorage.getItem(LEGACY_KEY)||"[]");return Array.isArray(raw)?raw:[]}catch(e){return []}
}
// v2 had receipt amounts but no order-level links. Recover links from current
// paid balances and preserve orders known to have been manually paid in v1.
function recoverAllocations(list,receipts,legacy=[]){
  const available=new Map(list.map(e=>[String(e.id),paidCents(e)]));
  const old=new Map(legacy.filter(e=>e&&e.id).map(e=>[String(e.id),e]));
  const candidates=list.map((e,i)=>({e,i})).filter(({e})=>paidCents(e)>0).sort((a,b)=>{
    const priority=e=>{const prev=old.get(String(e.id));return prev&&prev.paid===true?3:prev?0:paidCents(e)<entryTotal(e)?1:2};
    return priority(a.e)-priority(b.e)||a.e.date.localeCompare(b.e.date)||a.i-b.i;
  });
  // Reserve exact allocations before inferring old links.
  const recovered=receipts.map(p=>{
    if(!Array.isArray(p.allocations))return {...p};
    const clean=[];let left=p.amountCents;
    for(const a of p.allocations){
      if(!a||!Number.isSafeInteger(a.amountCents)||a.amountCents<=0)continue;
      const id=String(a.entryId),take=Math.min(left,a.amountCents,available.get(id)||0);
      if(take>0){clean.push({entryId:id,amountCents:take});available.set(id,available.get(id)-take);left-=take}
    }
    return {...p,allocations:clean};
  });
  for(const p of recovered){
    if(Array.isArray(p.allocations))continue;
    p.allocations=[];p.inferred=true;
    let left=p.amountCents;
    for(const {e} of candidates){
      if(left<=0)break;
      const id=String(e.id),prev=old.get(id);
      if(prev&&prev.paid===true)continue;
      const take=Math.min(left,available.get(id)||0);
      if(take>0){p.allocations.push({entryId:id,amountCents:take});available.set(id,available.get(id)-take);left-=take}
    }
    // Untraceable money remains in history but is not assigned to a manual order.
  }
  return recovered;
}
function loadState(){
  try{
    const raw=JSON.parse(localStorage.getItem(KEY)??localStorage.getItem(PREVIOUS_KEY)??localStorage.getItem(LEGACY_KEY)??"[]");
    const list=Array.isArray(raw)?raw:raw.entries;
    const receipts=Array.isArray(raw)?[]:raw.payments;
    const cleanEntries=(Array.isArray(list)?list:[]).filter(e=>e&&e.id&&validDate(e.date)&&Number.isSafeInteger(cents(e.amount))&&cents(e.amount)>0&&Number.isSafeInteger(cents(e.taxi??0))&&cents(e.taxi??0)>=0&&Number.isSafeInteger(entryTotal(e))).map(e=>withPaid({...e,id:String(e.id)},paidCents(e)));
    const cleanReceipts=(Array.isArray(receipts)?receipts:[]).filter(p=>p&&p.id&&validDate(p.date)&&Number.isSafeInteger(p.amountCents)&&p.amountCents>0).map(p=>({...p,id:String(p.id)}));
    return {entries:cleanEntries,payments:recoverAllocations(cleanEntries,cleanReceipts,readLegacyOrders())};
  }catch(e){return {entries:[],payments:[]}}
}
function commitState(nextEntries=entries,nextPayments=payments){
  // Atomic state write; v1 and v2 remain untouched safety copies.
  localStorage.setItem(KEY,JSON.stringify({entries:nextEntries,payments:nextPayments}));
  entries=nextEntries;
  payments=nextPayments;
}
function manualBase(list,receipts){
  const attributed=attributedAmounts(receipts);
  return list.map(e=>withPaid(e,Math.max(0,paidCents(e)-(attributed.get(String(e.id))||0))));
}
function applyReceipt(list,payment){
  const ordered=list.map((e,i)=>({e,i})).filter(({e})=>debtCents(e)>0).sort((a,b)=>a.e.date.localeCompare(b.e.date)||a.i-b.i);
  const next=list.slice(),allocations=[];
  let left=payment.amountCents;
  for(const {e,i} of ordered){
    if(left<=0)break;
    const applied=Math.min(left,debtCents(e));
    next[i]=withPaid(e,paidCents(e)+applied);
    allocations.push({entryId:String(e.id),amountCents:applied});
    left-=applied;
  }
  return {entries:next,payment:{...payment,allocations}};
}
function allocatePayment(list,amount){
  if(!Number.isSafeInteger(amount)||amount<=0)throw new Error("Введи сумму больше нуля, не более двух знаков после запятой.");
  const outstanding=totalDebt(list);
  if(amount>outstanding)throw new Error("Сумма превышает задолженность: "+moneyCents(outstanding)+".");
  return applyReceipt(list,{amountCents:amount}).entries;
}
function addReceipt(list,payment){
  if(!Number.isSafeInteger(payment.amountCents)||payment.amountCents<=0)throw new Error("Введи корректную сумму.");
  const outstanding=totalDebt(list);
  if(payment.amountCents>outstanding)throw new Error("Сумма превышает задолженность: "+moneyCents(outstanding)+".");
  return applyReceipt(list,payment);
}
function replayReceipts(base,receipts){
  let next=base.slice();const tracked=[];
  for(const p of receipts){const result=applyReceipt(next,p);next=result.entries;tracked.push(result.payment)}
  return {entries:next,payments:tracked};
}
function recalculatePayments(nextReceipts){
  return replayReceipts(manualBase(entries,payments),nextReceipts);
}
function commitReplayed(base,receipts=payments){
  const result=replayReceipts(base,receipts);commitState(result.entries,result.payments);
}
function unallocatedCents(receipts=payments){
  return receipts.reduce((sum,p)=>sum+Math.max(0,p.amountCents-allocatedTotal(p)),0);
}
function percentLabel(paid,total){
  if(!paid||!total)return "0%";
  if(paid>=total)return "100%";
  const p=paid/total*100;
  if(p<0.1)return "<0,1%";
  if(p>99.9)return ">99,9%";
  return new Intl.NumberFormat("ru-RU",{maximumFractionDigits:1}).format(p)+"%";
}
function status(e){return isPaid(e)?"paid":paidCents(e)>0?"partial":"unpaid"}
function statusLabel(e){return isPaid(e)?"Оплачен ✓":paidCents(e)>0?"Оплачено на "+percentLabel(paidCents(e),entryTotal(e)):"Не оплачен"}
function editStatusOptions(e){
  return '<option value="keep" selected>'+escapeHTML(statusLabel(e))+' — '+escapeHTML(moneyCents(paidCents(e)))+'</option><option value="false">Отметить неоплаченным</option><option value="true">Отметить полностью оплаченным</option>';
}
function save(){commitState()}
function monthEntries(){return entries.filter(e=>{let d=date(e.date);return d.getFullYear()===view.getFullYear()&&d.getMonth()===view.getMonth()})}
function totals(a){return a.reduce((o,e)=>(o[e.date]=(o[e.date]||0)+Number(e.amount),o),{})}
function isPaid(e){return debtCents(e)===0}
function render(){ $("monthTitle").textContent=months[view.getMonth()]+" "+view.getFullYear();$("todayLabel").textContent=new Intl.DateTimeFormat("ru-RU",{day:"numeric",month:"long"}).format(today);if(!$("incomeDate").value)$("incomeDate").value=key(today);stats();calendar();details()}
function stats(){
  const earned=monthEntries().reduce((sum,e)=>sum+cents(e.amount),0);
  $("monthTotal").textContent=moneyCents(earned);
  $("monthCaption").textContent="За "+months[view.getMonth()];
  $("averageTotal").textContent=moneyCents(totalDebt());
  $("paidTotal").textContent=moneyCents(totalPayments());
  $("bestDay").textContent=moneyCents(entries.reduce((sum,e)=>sum+debtWithoutTaxi(e),0));
  $("bestDayCaption").textContent="Остаток без учета такси";
}
function calendar(){
  const g=$("calendarGrid");g.innerHTML="";
  const y=view.getFullYear(),m=view.getMonth(),off=(new Date(y,m,1).getDay()+6)%7,n=new Date(y,m+1,0).getDate(),orders=monthEntries();
  for(let i=0;i<off;i++){let b=document.createElement("div");b.className="day-cell outside";g.append(b)}
  for(let d=1;d<=n;d++){
    const k=key(new Date(y,m,d)),dayOrders=orders.filter(e=>e.date===k),earned=dayOrders.reduce((s,e)=>s+cents(e.amount),0),total=dayOrders.reduce((s,e)=>s+entryTotal(e),0),paid=dayOrders.reduce((s,e)=>s+paidCents(e),0);
    const state=!dayOrders.length?"":paid===total?" has-income day-paid":paid>0?" day-partial":" day-unpaid";
    const b=document.createElement("button");b.type="button";b.className="day-cell"+state+(k===selected?" selected":"")+(k===key(today)?" today":"");
    if(paid>0&&paid<total)b.style.setProperty("--paid-percent",(paid/total*100)+"%");
    b.setAttribute("aria-label",longDate(k)+(earned?", доход "+moneyCents(earned):"")+(total?", оплачено "+percentLabel(paid,total):""));
    let num=document.createElement("span");num.className="day-number";num.textContent=d;b.append(num);
    if(earned){let a=document.createElement("span");a.className="day-amount";a.textContent=calendarAmount(fromCents(earned));b.append(a)}
    if(paid>0&&paid<total){let p=document.createElement("span");p.className="day-percent";p.textContent=percentLabel(paid,total);b.append(p)}
    b.addEventListener("click",()=>{selected=k;$("incomeDate").value=k;calendar();details();openDetails()});g.append(b);
  }
}
function escapeHTML(v){return String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function numberOptions(max,step=1,current=0){let out="";for(let n=0;n<=max+1e-9;n+=step){let v=Number(n.toFixed(2));out+=`<option value="${v}" ${v===Number(current)?"selected":""}>${String(v).replace(".",",")}</option>`}return out}
function details(){setDetailMode("ДЕТАЛИ ЗА ДЕНЬ",longDate(selected),false);let a=entries.filter(e=>e.date===selected),root=$("dayEntries");$("detailTitle").textContent=longDate(selected);$("detailTotal").textContent=money(a.reduce((s,e)=>s+Number(e.amount),0));root.innerHTML="";if(!a.length){root.innerHTML='<div class="detail-empty">За этот день записей пока нет.<br>Добавь доход через форму на странице.</div>';return}a.forEach(e=>{let r=document.createElement("div");r.className="entry-row entry-row-editable";r.dataset.entryId=e.id;let info=document.createElement("div");info.className="entry-info";let note=document.createElement("div");note.className="entry-note";note.textContent=e.note||"Доход";info.append(note);let meta=document.createElement("div");meta.className="entry-meta";let lines=[["Площадка",e.platform||"—"],["Интеркомы",e.intercoms??0],["Базы",e.bases??0],["Рации",e.radios??0],["Коммутация",e.commutation||"Нет"],["Переработка",String(e.overtime??0).replace(".",",")+" ч"]];lines.forEach(([label,value])=>{let line=document.createElement("div");line.textContent=label+": "+value;meta.append(line)});info.append(meta);let right=document.createElement("div");right.className="entry-right";let actions=document.createElement("div");actions.className="entry-actions";let pay=document.createElement("button");pay.className="entry-edit payment-toggle is-"+status(e);pay.type="button";pay.textContent=statusLabel(e);pay.addEventListener("click",()=>{let current=entries.find(x=>x.id===e.id);if(!current)return;const full=!isPaid(current);if(!full&&attributedTo(current.id)>0){alert("Этот заказ оплачен добавленным платежом. Чтобы отменить оплату, измени или удали платеж в истории «Оплаченная сумма».");return}if(!confirm((full?"Отметить заказ полностью оплаченным вручную?":"Отметить заказ неоплаченным вручную?")+" История добавленных платежей не изменится."))return;commitState(entries.map(x=>x.id===e.id?withPaid(x,full?entryTotal(x):0):x));render()});let edit=document.createElement("button");edit.className="entry-edit";edit.type="button";edit.textContent="Изменить";edit.addEventListener("click",()=>showEdit(e.id));let del=document.createElement("button");del.className="entry-edit delete-entry";del.type="button";del.textContent="Удалить запись";del.addEventListener("click",()=>{if(confirm("Удалить эту запись? История платежей сохранится, а их суммы перераспределятся по оставшимся заказам.")){commitReplayed(manualBase(entries,payments).filter(x=>x.id!==e.id));render()}});let buttonStack=document.createElement("div");buttonStack.className="entry-button-stack";buttonStack.append(edit,pay,del);actions.append(buttonStack);right.append(actions);let amountRow=document.createElement("div");amountRow.className="entry-amount-row";let taxiLine=document.createElement("div");taxiLine.className="entry-breakdown-line";let taxiLabel=document.createElement("span");taxiLabel.textContent="Такси:";let taxiValue=document.createElement("span");taxiValue.textContent=money(Number(e.taxi??0));taxiLine.append(taxiLabel,taxiValue);let earnedLine=document.createElement("div");earnedLine.className="entry-breakdown-line";let earnedLabel=document.createElement("span");earnedLabel.textContent="Заработано:";let earnedValue=document.createElement("span");earnedValue.textContent=money(Number(e.amount));earnedLine.append(earnedLabel,earnedValue);let totalLine=document.createElement("div");totalLine.className="entry-breakdown-line entry-breakdown-total";let totalLabel=document.createElement("strong");totalLabel.textContent="ИТОГО:";let totalValue=document.createElement("strong");totalValue.textContent=moneyCents(entryTotal(e));totalLine.append(totalLabel,totalValue);amountRow.append(taxiLine,earnedLine,totalLine);if(status(e)==="partial"){for(const [label,value,kind] of [["Оплачено:",paidCents(e),"paid"],["Осталось:",debtCents(e),"remaining"]]){let line=document.createElement("div");line.className="entry-breakdown-line entry-payment-"+kind;let title=document.createElement("span"),amount=document.createElement("strong");title.textContent=label;amount.textContent=moneyCents(value);line.append(title,amount);amountRow.append(line)}}r.append(info,right,amountRow);root.append(r)})}
function showEdit(id){let e=entries.find(x=>x.id===id);if(!e)return;let box=document.createElement("form");box.className="edit-entry-form";box.innerHTML=`<div class="edit-form-title">Редактирование записи</div><label>Дата<input type="date" name="date" value="${escapeHTML(e.date)}" required></label><label>Сумма, ₽<input type="number" name="amount" min="0.01" step="0.01" inputmode="decimal" value="${escapeHTML(e.amount)}" required></label><label>Такси, ₽<input type="number" name="taxi" min="0" step="0.01" inputmode="decimal" value="${escapeHTML(e.taxi??0)}"></label><label>Площадка<input type="text" name="platform" maxlength="100" value="${escapeHTML(e.platform||"")}" placeholder="Название площадки"></label><div class="form-row"><label>Кол-во интеркомов<select name="intercoms">${numberOptions(100,1,e.intercoms??0)}</select></label><label>Кол-во раций<select name="radios">${numberOptions(100,1,e.radios??0)}</select></label></div><div class="form-row"><label>Кол-во баз<select name="bases">${numberOptions(100,1,e.bases??0)}</select></label><label>Коммутация<select name="commutation"><option value="Нет" ${(e.commutation||"Нет")==="Нет"?"selected":""}>Нет</option><option value="Да" ${e.commutation==="Да"?"selected":""}>Да</option></select></label></div><label>Статус оплаты<select name="paid">${editStatusOptions(e)}</select></label><label>Часы переработки<select name="overtime">${numberOptions(24,.5,e.overtime??0)}</select></label><label>Комментарий<input type="text" name="note" maxlength="120" value="${escapeHTML(e.note||"")}" placeholder="Комментарий"></label><div class="edit-form-actions"><button type="button" class="edit-cancel">Отмена</button><button type="submit" class="edit-save">Сохранить</button></div>`;rootReplace(box,id);box.querySelector(".edit-cancel").addEventListener("click",()=>details());box.addEventListener("submit",ev=>{ev.preventDefault();let f=new FormData(box),amount=Number(f.get("amount")),taxi=Number(f.get("taxi")||0),d=String(f.get("date")||"");if(!d||!Number.isSafeInteger(cents(amount))||cents(amount)<=0||!Number.isSafeInteger(cents(taxi))||cents(taxi)<0||!Number.isSafeInteger(cents(amount)+cents(taxi))){alert("Проверь дату, сумму и такси (не меньше 0).");return}let idx=entries.findIndex(x=>x.id===id);if(idx<0)return;let changed={...entries[idx],date:d,amount,taxi,platform:String(f.get("platform")||"").trim(),intercoms:Number(f.get("intercoms")),radios:Number(f.get("radios")),bases:Number(f.get("bases")),commutation:String(f.get("commutation")||"Нет"),overtime:Number(f.get("overtime")),note:String(f.get("note")||"").trim()};const choice=f.get("paid"),previous=entries[idx],tracked=attributedTo(id);if(choice==="false"&&tracked>0){alert("Чтобы отменить оплату добавленным платежом, измени или удали его в истории «Оплаченная сумма».");return}if(choice!=="keep"&&!confirm("Изменить статус оплаты вручную? История добавленных платежей не изменится."))return;const changedOrder=changed.date!==previous.date||entryTotal(changed)!==entryTotal(previous);if(changedOrder){const base=manualBase(entries,payments);const nextPaid=choice==="true"?entryTotal(changed):choice==="false"?0:paidCents(base[idx]);commitReplayed(base.map((x,i)=>i===idx?withPaid(changed,nextPaid):x))}else{const nextPaid=choice==="true"?entryTotal(changed):choice==="false"?0:paidCents(previous);commitState(entries.map((x,i)=>i===idx?withPaid(changed,nextPaid):x))}selected=d;let dt=date(d);view=new Date(dt.getFullYear(),dt.getMonth(),1);$("incomeDate").value=d;render();openDetails()})}
function rootReplace(form,id){let row=Array.from($("dayEntries").children).find(el=>el.dataset.entryId===id);if(row)row.replaceWith(form)}
function setDetailMode(eyebrow,title,list){
  const card=$("dayModal").querySelector(".modal-card");
  card.classList.toggle("unpaid-list-mode",list);
  $("detailEyebrow").textContent=eyebrow;
  $("detailTitle").textContent=title;
  $("detailTotal").parentElement.style.display=list?"none":"";
}
function openDetails(){
  $("dayModal").classList.add("is-open");$("dayModal").setAttribute("aria-hidden","false");document.body.classList.add("modal-open");
  const card=$("dayModal").querySelector(".modal-card");card.scrollTop=0;card.scrollLeft=0;$("dayEntries").scrollTop=0;
  $("closeDayModal").focus({preventScroll:true});
}
function closeDetails(){$("dayModal").classList.remove("is-open");$("dayModal").setAttribute("aria-hidden","true");document.body.classList.remove("modal-open")}
function appendListTotal(root,total){
  let row=document.createElement("div");row.className="month-earnings-total";
  let label=document.createElement("strong");label.textContent="ИТОГО:";
  let amount=document.createElement("strong");amount.textContent=moneyCents(total);
  row.append(label,amount);root.append(row);
}
function groupedDates(list,valueFn){
  const byDate={};
  for(const e of list){const amount=valueFn(e);if(amount>0)byDate[e.date]=(byDate[e.date]||0)+amount}
  return Object.entries(byDate).sort((a,b)=>a[0].localeCompare(b[0]));
}
function openDateList(title,rows,emptyMessage,eyebrow,description=""){
  const root=$("dayEntries");setDetailMode(eyebrow,title,true);root.innerHTML="";
  if(description){let p=document.createElement("p");p.className="payment-history-note";p.textContent=description;root.append(p)}
  if(!rows.length){let empty=document.createElement("div");empty.className="detail-empty";empty.textContent=emptyMessage;root.append(empty)}
  else{
    let lastMonth="";
    for(const [d,amount] of rows){
      const dt=date(d),monthKey=dt.getFullYear()+"-"+dt.getMonth();
      if(monthKey!==lastMonth){
        const heading=document.createElement("strong");heading.className="unpaid-month-heading";
        const monthText=new Intl.DateTimeFormat("ru-RU",{month:"long",year:"numeric"}).format(dt).replace(" г.","");
        heading.textContent=monthText.charAt(0).toLocaleUpperCase("ru-RU")+monthText.slice(1)+":";root.append(heading);lastMonth=monthKey;
      }
      const row=document.createElement("div");row.className="unpaid-date-row";
      const dateLabel=document.createElement("span");dateLabel.textContent=longDate(d).replace(" г.","")+": ";
      const amountLabel=document.createElement("strong");amountLabel.textContent=moneyCents(amount);
      row.append(dateLabel,amountLabel);root.append(row);
    }
  }
  appendListTotal(root,rows.reduce((sum,item)=>sum+item[1],0));openDetails();
}
function openUnpaidDetails(){openDateList("Не оплачено без такси",groupedDates(entries,debtWithoutTaxi),"Неоплаченных заказов без такси нет.","ЗАДОЛЖЕННОСТЬ")}
function openUnpaidTotalDetails(){openDateList("Общая неоплаченная сумма",groupedDates(entries,debtCents),"Неоплаченных заказов нет.","ЗАДОЛЖЕННОСТЬ")}
function openMonthEarningsDetails(){openDateList("Заработано за месяц",groupedDates(monthEntries(),e=>cents(e.amount)),"В этом месяце пока нет записей о доходе.","ЗАРАБОТОК")}
function openPaymentHistory(){
  const root=$("dayEntries");setDetailMode("ИСТОРИЯ ОПЛАТ","Оплаченная сумма",true);root.innerHTML="";
  const description=document.createElement("p");description.className="payment-history-note";description.textContent="Изменение или удаление платежа пересчитает задолженность и календарь. Ручные отметки в историю не входят.";root.append(description);
  if(payments.some(p=>p.inferred)){
    const note=document.createElement("p");note.className="payment-history-migration";note.textContent="Для ранее добавленных платежей распределение восстановлено по доступным данным. Проверь результат после корректировки.";root.append(note);
  }
  const unallocated=unallocatedCents();
  if(unallocated>0){
    const p=document.createElement("p");p.className="payment-history-migration";p.textContent="Сумма без привязки к заказам: "+moneyCents(unallocated)+". При пересчете она будет направлена на оставшиеся долги.";root.append(p);
  }
  const ordered=payments.slice().sort((a,b)=>a.date.localeCompare(b.date));
  if(!ordered.length){const empty=document.createElement("div");empty.className="detail-empty";empty.textContent="Добавленных платежей пока нет.";root.append(empty)}
  let lastMonth="";
  for(const p of ordered){
    const dt=date(p.date),monthKey=dt.getFullYear()+"-"+dt.getMonth();
    if(monthKey!==lastMonth){
      const heading=document.createElement("strong");heading.className="unpaid-month-heading";
      const monthText=new Intl.DateTimeFormat("ru-RU",{month:"long",year:"numeric"}).format(dt).replace(" г.","");
      heading.textContent=monthText.charAt(0).toLocaleUpperCase("ru-RU")+monthText.slice(1)+":";root.append(heading);lastMonth=monthKey;
    }
    const row=document.createElement("div");row.className="payment-history-row";
    const info=document.createElement("div");info.className="payment-history-info";
    const day=document.createElement("span");day.textContent=longDate(p.date).replace(" г.","")+": ";
    const amount=document.createElement("strong");amount.textContent=moneyCents(p.amountCents);info.append(day,amount);
    const actions=document.createElement("div");actions.className="payment-history-actions";
    const edit=document.createElement("button");edit.type="button";edit.className="payment-history-edit";edit.textContent="Изменить";edit.setAttribute("aria-label","Изменить платеж от "+longDate(p.date)+" на "+moneyCents(p.amountCents));edit.addEventListener("click",()=>openPaymentEdit(p.id));
    const del=document.createElement("button");del.type="button";del.className="payment-history-delete";del.textContent="Удалить";del.setAttribute("aria-label","Удалить платеж от "+longDate(p.date)+" на "+moneyCents(p.amountCents));del.addEventListener("click",()=>deletePayment(p.id));
    actions.append(edit,del);row.append(info,actions);root.append(row);
  }
  appendListTotal(root,totalPayments());openDetails();
}
function deletePayment(id){
  const payment=payments.find(p=>p.id===id);if(!payment)return;
  if(!confirm("Удалить платеж от "+longDate(payment.date)+" на "+moneyCents(payment.amountCents)+"? Задолженность будет пересчитана."))return;
  try{
    const result=recalculatePayments(payments.filter(p=>p.id!==id));commitState(result.entries,result.payments);
    $("paymentFeedback").textContent="Платеж удален.";render();openPaymentHistory();
  }catch(e){alert("Не удалось удалить платеж: "+e.message)}
}
function updatePayment(id,newDate,amount){
  const old=payments.find(p=>p.id===id);if(!old)throw new Error("Платеж не найден.");
  if(!validDate(newDate))throw new Error("Проверь дату платежа.");
  if(!Number.isSafeInteger(amount)||amount<=0)throw new Error("Введи корректную сумму больше нуля.");
  const max=old.amountCents+totalDebt();
  if(amount>max)throw new Error("Максимальная сумма с учетом текущего долга: "+moneyCents(max)+".");
  const next=payments.map(p=>p.id===id?{...p,date:newDate,amountCents:amount}:p);
  // A date-only correction doesn't change existing allocations.
  if(amount===old.amountCents){commitState(entries,next);return}
  const result=recalculatePayments(next);commitState(result.entries,result.payments);
}
function openPaymentEdit(id){
  const p=payments.find(x=>x.id===id);if(!p)return;
  setDetailMode("ИСТОРИЯ ОПЛАТ","Изменить платеж",false);
  const root=$("dayEntries");root.innerHTML="";
  const max=p.amountCents+totalDebt(),form=document.createElement("form");form.className="edit-entry-form payment-form";form.noValidate=true;
  form.innerHTML='<label>Дата платежа<input type="date" name="paymentDate" value="'+escapeHTML(p.date)+'" required></label><label>Сумма оплаты, ₽<input name="payment" type="number" min="0.01" step="0.01" inputmode="decimal" value="'+escapeHTML(fromCents(p.amountCents))+'" max="'+escapeHTML(fromCents(max))+'" required></label><p class="payment-hint">При изменении суммы платежи будут перераспределены от старых заказов к новым. Максимум: '+escapeHTML(moneyCents(max))+'.</p><p class="payment-form-error" role="alert" aria-live="polite"></p><div class="edit-form-actions"><button type="button" class="edit-cancel">Отмена</button><button type="submit" class="edit-save">Сохранить</button></div>';
  const input=form.elements.payment,dateInput=form.elements.paymentDate,error=form.querySelector(".payment-form-error");
  form.querySelector(".edit-cancel").addEventListener("click",openPaymentHistory);
  form.addEventListener("submit",ev=>{
    ev.preventDefault();error.textContent="";
    const raw=Number(input.value),amount=cents(raw);
    if(!input.value||!Number.isFinite(raw)||raw<=0||!Number.isSafeInteger(amount)||Math.abs(raw*100-amount)>1e-6){error.textContent="Введи корректную сумму больше нуля (до двух знаков после запятой).";return}
    try{
      updatePayment(id,dateInput.value,amount);
      $("paymentFeedback").textContent="Платеж изменен.";render();openPaymentHistory();
    }catch(e){error.textContent=e.message||"Не удалось изменить платеж."}
  });
  root.append(form);openDetails();
}
function openPaymentForm(){
  setDetailMode("ОПЛАТА","Добавить оплату",false);
  const root=$("dayEntries");root.innerHTML="";
  const balance=totalDebt();
  const form=document.createElement("form");form.className="edit-entry-form payment-form";form.noValidate=true;
  form.innerHTML='<div class="payment-balance"><span>Общая неоплаченная сумма</span><strong>'+escapeHTML(moneyCents(balance))+'</strong></div><label>Сумма оплаты, ₽<input name="payment" type="number" min="0.01" step="0.01" inputmode="decimal" placeholder="Например, 20000" required></label><p class="payment-hint">Платеж погасит самые старые неоплаченные заказы, включая такси. Остаток закроет часть следующего заказа.</p><p class="payment-form-error" role="alert" aria-live="polite"></p><div class="edit-form-actions"><button type="button" class="edit-cancel">Отмена</button><button type="submit" class="edit-save">Добавить оплату</button></div>';
  const input=form.elements.payment,error=form.querySelector(".payment-form-error"),submit=form.querySelector(".edit-save");input.max=fromCents(balance);
  if(balance===0){input.disabled=true;submit.disabled=true;error.textContent="Задолженности нет."}
  form.querySelector(".edit-cancel").addEventListener("click",closeDetails);
  form.addEventListener("submit",ev=>{
    ev.preventDefault();error.textContent="";
    const raw=Number(input.value),amount=cents(raw);
    if(!input.value||!Number.isFinite(raw)||raw<=0||!Number.isSafeInteger(amount)||Math.abs(raw*100-amount)>1e-6){error.textContent="Введи корректную сумму больше нуля (до двух знаков после запятой).";return}
    try{
      const receipt={id:newId(),date:key(new Date()),amountCents:amount};
      const result=addReceipt(entries,receipt);
      commitState(result.entries,[...payments,result.payment]);
      closeDetails();render();
      $("paymentFeedback").textContent="Добавлена оплата: "+moneyCents(amount);
    }catch(e){error.textContent=e.message||"Не удалось сохранить платеж."}
  });
  root.append(form);openDetails();
}
$("monthEarningsDetailsCard").addEventListener("click",openMonthEarningsDetails);$("monthEarningsDetailsCard").addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();openMonthEarningsDetails()}});$("unpaidTotalDetailsCard").addEventListener("click",openUnpaidTotalDetails);$("unpaidTotalDetailsCard").addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();openUnpaidTotalDetails()}});$("unpaidDetailsCard").addEventListener("click",openUnpaidDetails);$("unpaidDetailsCard").addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();openUnpaidDetails()}});$("paidDetailsCard").addEventListener("click",openPaymentHistory);$("paidDetailsCard").addEventListener("keydown",e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();openPaymentHistory()}});$("addPaymentBtn").addEventListener("click",openPaymentForm);$("closeDayModal").addEventListener("click",closeDetails);$("modalBackdrop").addEventListener("click",closeDetails);document.addEventListener("keydown",e=>{if(e.key==="Escape"&&$("dayModal").classList.contains("is-open"))closeDetails()});
$("incomeForm").addEventListener("submit",e=>{e.preventDefault();let d=$("incomeDate").value,a=Number($("incomeAmount").value),taxi=Number($("incomeTaxi").value||0),note=$("incomeNote").value.trim(),platform=$("incomePlatform").value.trim(),intercoms=Number($("incomeIntercoms").value),radios=Number($("incomeRadios").value),overtime=Number($("incomeOvertime").value),bases=Number($("incomeBases").value),commutation=$("incomeCommutation").value;if(!d||!Number.isSafeInteger(cents(a))||cents(a)<=0||!Number.isSafeInteger(cents(taxi))||cents(taxi)<0||!Number.isSafeInteger(cents(a)+cents(taxi))){$("formMessage").textContent="Укажи корректную дату, сумму и такси не меньше 0.";return}commitState([...entries,{id:newId(),date:d,amount:a,taxi,note,platform,intercoms,radios,overtime,bases,commutation,paid:false,paidCents:0}]);selected=d;let dt=date(d);view=new Date(dt.getFullYear(),dt.getMonth(),1);$("incomeAmount").value="";$("incomeTaxi").value="0";$("incomeNote").value="";$("incomePlatform").value="";$("incomeIntercoms").value="0";$("incomeRadios").value="0";$("incomeOvertime").value="0";$("incomeBases").value="0";$("incomeCommutation").value="Нет";$("formMessage").textContent="Доход добавлен.";render();openDetails()});
$("prevMonth").addEventListener("click",()=>{view.setMonth(view.getMonth()-1);render()});$("nextMonth").addEventListener("click",()=>{view.setMonth(view.getMonth()+1);render()});
function parseCSV(text){text=text.replace(/^\uFEFF/,"");let first=text.split(/\r?\n/,1)[0]||"",delimiter=(first.match(/;/g)||[]).length>=(first.match(/,/g)||[]).length?";":",";let rows=[],row=[],cell="",quoted=false;for(let i=0;i<text.length;i++){let ch=text[i];if(ch==='"'){if(quoted&&text[i+1]==='"'){cell+='"';i++}else quoted=!quoted}else if(ch===delimiter&&!quoted){row.push(cell);cell=""}else if((ch==="\n"||ch==="\r")&&!quoted){if(ch==="\r"&&text[i+1]==="\n")i++;row.push(cell);if(row.some(v=>v.trim()!==""))rows.push(row);row=[];cell=""}else cell+=ch}row.push(cell);if(row.some(v=>v.trim()!==""))rows.push(row);return rows}
function csvNumber(value,fallback=0){let raw=String(value??"").trim().replace(/[ \u00a0]/g,"").replace(",",".");if(!raw)return fallback;let n=Number(raw);return Number.isFinite(n)?n:NaN}
function restoreCSV(text){
  const rows=parseCSV(text);
  if(rows.length<2)throw new Error("В файле нет записей.");
  const headers=rows[0].map(v=>v.trim().toLocaleLowerCase("ru-RU")),idx=name=>headers.indexOf(name.toLocaleLowerCase("ru-RU"));
  const dateCol=idx("дата"),amountCol=idx("сумма, rub");
  if(dateCol<0||amountCol<0)throw new Error("Не удалось распознать CSV. Используй файл, скачанный с этого сайта.");
  const col={taxi:idx("такси, rub"),platform:idx("площадка"),intercoms:idx("кол-во интеркомов"),radios:idx("кол-во раций"),bases:idx("кол-во баз"),commutation:idx("коммутация"),paid:idx("статус оплаты"),overtime:idx("часы переработки"),note:idx("комментарий"),paidAmount:idx("оплачено, rub"),kind:idx("тип записи"),paymentAmount:idx("сумма платежа, rub"),id:idx("id записи"),allocation:idx("распределение платежа"),inferred:idx("распределение восстановлено")};
  const restored=[],receipts=[],usedIds=new Set();
  for(let n=1;n<rows.length;n++){
    const r=rows[n],d=String(r[dateCol]??"").trim(),kind=col.kind<0?"":String(r[col.kind]??"").trim().toLocaleLowerCase("ru-RU");
    if(!validDate(d))throw new Error("Некорректная дата в строке "+(n+1)+".");
    const id=col.id<0||!String(r[col.id]??"").trim()?newId():String(r[col.id]).trim();
    if(usedIds.has(id))throw new Error("Повторяющийся ID записи в строке "+(n+1)+".");usedIds.add(id);
    if(kind==="платеж"||kind==="платёж"){
      const amount=cents(csvNumber(r[col.paymentAmount],NaN));
      if(!Number.isSafeInteger(amount)||amount<=0)throw new Error("Некорректная сумма платежа в строке "+(n+1)+".");
      const receipt={id,date:d,amountCents:amount};
      if(col.allocation>=0&&String(r[col.allocation]??"").trim()){
        try{
          const allocation=JSON.parse(r[col.allocation]);
          if(!Array.isArray(allocation)||allocation.some(a=>!a||typeof a.entryId!=="string"||!Number.isSafeInteger(a.amountCents)||a.amountCents<=0)||allocation.reduce((s,a)=>s+a.amountCents,0)>amount)throw new Error();
          receipt.allocations=allocation;
        }catch(e){throw new Error("Некорректное распределение платежа в строке "+(n+1)+".")}
      }
      if(col.inferred>=0&&String(r[col.inferred]??"").trim()==="1")receipt.inferred=true;
      receipts.push(receipt);continue;
    }
    if(kind&&kind!=="заказ")throw new Error("Неизвестный тип записи в строке "+(n+1)+".");
    const amount=csvNumber(r[amountCol],NaN),taxi=col.taxi<0?0:csvNumber(r[col.taxi],0);
    if(!Number.isSafeInteger(cents(amount))||cents(amount)<=0||!Number.isSafeInteger(cents(taxi))||cents(taxi)<0||!Number.isSafeInteger(cents(amount)+cents(taxi)))throw new Error("Некорректная сумма в строке "+(n+1)+".");
    const intercoms=col.intercoms<0?0:csvNumber(r[col.intercoms],0),radios=col.radios<0?0:csvNumber(r[col.radios],0),bases=col.bases<0?0:csvNumber(r[col.bases],0),overtime=col.overtime<0?0:csvNumber(r[col.overtime],0);
    if([intercoms,radios,bases,overtime].some(v=>!Number.isFinite(v)||v<0))throw new Error("Некорректное числовое значение в строке "+(n+1)+".");
    const paymentStatus=col.paid<0?"Не оплачен":String(r[col.paid]??"").trim().toLocaleLowerCase("ru-RU");
    const e={id,date:d,amount,taxi,platform:col.platform<0?"":String(r[col.platform]??""),intercoms,radios,bases,commutation:col.commutation<0?"Нет":String(r[col.commutation]??"Нет"),overtime,note:col.note<0?"":String(r[col.note]??"")};
    let paid=paymentStatus==="оплачен"||paymentStatus==="оплачено"||paymentStatus==="paid"?entryTotal(e):0;
    if(col.paidAmount>=0&&String(r[col.paidAmount]??"").trim()!==""){
      paid=cents(csvNumber(r[col.paidAmount],NaN));
      if(!Number.isSafeInteger(paid)||paid<0||paid>entryTotal(e))throw new Error("Некорректная оплаченная сумма в строке "+(n+1)+".");
    }else if(paymentStatus.includes("частич")){
      throw new Error("Для частично оплаченного заказа нужна точная оплаченная сумма в строке "+(n+1)+".");
    }
    restored.push(withPaid(e,paid));
  }
  // For a current-format CSV, validate exact links; old CSVs are inferred.
  const available=new Map(restored.map(e=>[String(e.id),paidCents(e)]));
  for(const p of receipts)for(const a of allocationsOf(p)){
    if((available.get(a.entryId)||0)<a.amountCents)throw new Error("Распределение платежей не соответствует оплаченным суммам заказов.");
    available.set(a.entryId,available.get(a.entryId)-a.amountCents);
  }
  return {entries:restored,payments:recoverAllocations(restored,receipts)};
}
function makeCSV(list=entries,receipts=payments){
  const header=["Дата","Сумма, RUB","Такси, RUB","Площадка","Кол-во интеркомов","Кол-во раций","Кол-во баз","Коммутация","Статус оплаты","Часы переработки","Комментарий","Оплачено, RUB","Тип записи","Сумма платежа, RUB","ID записи","Распределение платежа","Распределение восстановлено"];
  const orders=list.map(e=>[e.date,e.amount,e.taxi??0,e.platform||"",e.intercoms??0,e.radios??0,e.bases??0,e.commutation||"Нет",isPaid(e)?"Оплачен":paidCents(e)>0?"Частично оплачен":"Не оплачен",e.overtime??0,e.note||"",fromCents(paidCents(e)),"Заказ","",e.id,"",""]);
  const history=receipts.map(p=>{const row=Array(header.length).fill("");row[0]=p.date;row[12]="Платеж";row[13]=fromCents(p.amountCents);row[14]=p.id;row[15]=JSON.stringify(allocationsOf(p));row[16]=p.inferred?"1":"";return row});
  return "\uFEFF"+[header,...orders,...history].map(r=>r.map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(";")).join("\n");
}
$("importBtn").addEventListener("click",()=>$("importFile").click());
$("importFile").addEventListener("change",async e=>{
  let file=e.target.files&&e.target.files[0];if(!file)return;
  try{
    let restored=restoreCSV(await file.text());
    if(!confirm("В CSV найдено заказов: "+restored.entries.length+", платежей: "+restored.payments.length+". Текущие данные будут заменены данными из файла. Продолжить?"))return;
    commitState(restored.entries,restored.payments);render();
    alert("Восстановлено заказов: "+entries.length+", платежей: "+payments.length+".");
  }catch(err){alert("Не удалось восстановить данные: "+err.message)}finally{e.target.value=""}
});
$("exportBtn").addEventListener("click",()=>{
  if(!entries.length&&!payments.length){alert("Пока нет записей для экспорта.");return}
  const blob=new Blob([makeCSV()],{type:"text/csv;charset=utf-8"}),url=URL.createObjectURL(blob),a=document.createElement("a");
  a.href=url;a.download="moi-dohody.csv";a.click();URL.revokeObjectURL(url)
});
render();
})();