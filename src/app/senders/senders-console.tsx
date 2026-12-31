'use client';
import { useCallback, useEffect, useState } from 'react';

type Sender = { id:number; label:string; sender_name:string; sender_email:string; provider_type:string; daily_limit:number; is_active:boolean; health_status:string; sent_24h:number; last_error:string|null };
const empty = { providerType:'custom_smtp', label:'', senderName:'', senderEmail:'', smtpHost:'smtp.gmail.com', smtpPort:'587', smtpSecure:false, smtpUser:'', smtpPassword:'', appsScriptUrl:'', appsScriptSecret:'', imapHost:'', imapPort:'993', imapSecure:true, imapUser:'', imapPassword:'', dailyLimit:'100', minDelaySeconds:'45', maxJitterSeconds:'30' };
export default function SendersConsole() {
  const [senders,setSenders] = useState<Sender[]>([]); const [form,setForm] = useState(empty); const [recipient,setRecipient] = useState(''); const [busy,setBusy] = useState(false); const [notice,setNotice] = useState(''); const [showCode,setShowCode] = useState(false);
  const load = useCallback(async()=>{ const r=await fetch('/api/campaign/senders',{cache:'no-store'}); if(r.ok){const data=await r.json();setSenders(data.senders??[]);} },[]);
  useEffect(()=>{void load();},[load]);
  const save = async(e:React.FormEvent)=>{e.preventDefault();setBusy(true);setNotice('');try{const r=await fetch('/api/campaign/senders',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(form)});const d=await r.json();if(!r.ok)throw new Error(d.error??'Save failed');setForm(empty);setNotice('Sender saved.');await load();}catch(e){setNotice(e instanceof Error?e.message:'Save failed');}finally{setBusy(false);}};
  const test = async(id:number)=>{if(!recipient.trim()){setNotice('Enter the test recipient email first.');return;}setBusy(true);setNotice('');try{const r=await fetch('/api/campaign/senders/test',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({senderId:id,recipient})});const d=await r.json();if(!r.ok)throw new Error(d.error??'Test failed');setNotice('Test email accepted by sender.');await load();}catch(e){setNotice(e instanceof Error?e.message:'Test failed');}finally{setBusy(false);}};
  const code = `const SHARED_SECRET = 'PASTE_THE_SAME_SECRET_IN_LEADPULSE';
function doPost(e) {
  const data = JSON.parse(e.postData.contents || '{}');
  if (data.secret !== SHARED_SECRET) return ContentService.createTextOutput(JSON.stringify({status:'error'})).setMimeType(ContentService.MimeType.JSON);
  GmailApp.sendEmail(data.to, data.subject, data.text || '', {htmlBody:data.html || undefined, name:data.senderName || undefined, replyTo:data.replyTo || undefined});
  return ContentService.createTextOutput(JSON.stringify({status:'success'})).setMimeType(ContentService.MimeType.JSON);
}`;
  const field = (label:string, child:React.ReactNode, wide=false) => <label className={wide?'field wide':'field'}>{label}{child}</label>;
  const input = (value:string,onChange:(v:string)=>void,props:Record<string,unknown>={}) => <input value={value} onChange={e=>onChange(e.target.value)} {...props}/>;
  return <main className="senders-page">
    <header className="page-header"><a href="/main" className="back-link">← Main dashboard</a><div><p className="eyebrow">CAMPAIGN OPERATIONS</p><h1>Sender management</h1><p className="intro">Configure delivery accounts, reply and bounce inboxes, and sending limits.</p></div></header>
    {notice&&<p role="status" className="notice">{notice}</p>}
    <section className="panel">
      <div className="section-heading"><div><p className="eyebrow">DELIVERY ACCOUNTS</p><h2>Configured senders</h2></div><span className="count">{senders.length} configured</span></div>
      <div className="recipient-row">{field('Test recipient',input(recipient,setRecipient,{type:'email',placeholder:'you@example.com'}))}<button type="button" className="button secondary" onClick={()=>void load()}>Refresh list</button></div>
      {senders.length===0?<div className="empty-state"><div className="empty-icon">✉</div><strong>No senders configured</strong><p>Add an SMTP or Google Apps Script account below to enable campaign dispatch.</p></div>:<div className="sender-list">{senders.map(s=><article key={s.id} className="sender-card"><div className="sender-info"><strong>{s.label}</strong><span>{s.sender_name} · {s.sender_email}</span><small>{s.health_status} · {s.is_active?'Active':'Inactive'} · {s.sent_24h}/{s.daily_limit} sent in rolling 24h</small>{s.last_error&&<small className="error">{s.last_error}</small>}</div><button disabled={busy} type="button" className="button primary" onClick={()=>void test(s.id)}>Test connection &amp; send email</button></article>)}</div>}
    </section>
    <section className="panel">
      <div className="section-heading"><div><p className="eyebrow">NEW ACCOUNT</p><h2>Add sender</h2><p className="section-copy">Enter the account details. Passwords are encrypted before storage.</p></div></div>
      <form onSubmit={save}>
        <div className="form-grid">
          <div className="wide provider-section"><span className="field-label">Choose a sending service</span><div className="provider-grid">
            <button type="button" className={form.providerType==='custom_smtp'&&form.smtpHost==='smtp.gmail.com'?'provider-card selected':'provider-card'} onClick={()=>setForm({...form,providerType:'custom_smtp',smtpHost:'smtp.gmail.com',smtpPort:'587',smtpSecure:false})}><span className="provider-icon google">G</span><span className="provider-name">Google Workspace</span><span className="provider-method">App Password · SMTP</span><span className="provider-state available">Available now</span></button>
            <button type="button" className={form.providerType==='google_apps_script'?'provider-card selected':'provider-card'} onClick={()=>setForm({...form,providerType:'google_apps_script'})}><span className="provider-icon script">⌘</span><span className="provider-name">Google Apps Script</span><span className="provider-method">Web App relay</span><span className="provider-state available">Available now</span></button>
            <button type="button" className={form.providerType==='custom_smtp'&&form.smtpHost!=='smtp.gmail.com'?'provider-card selected':'provider-card'} onClick={()=>setForm({...form,providerType:'custom_smtp',smtpHost:'',smtpPort:'587',smtpSecure:false})}><span className="provider-icon smtp">✉</span><span className="provider-name">Other SMTP</span><span className="provider-method">Any compatible SMTP service</span><span className="provider-state available">Available now</span></button>
            <article className="provider-card deferred" aria-disabled="true"><span className="provider-icon microsoft">M</span><span className="provider-name">Microsoft 365</span><span className="provider-method">Entra ID · OAuth 2.0</span><span className="provider-state planned">Post-MVP · deferred</span></article>
            <article className="provider-card deferred" aria-disabled="true"><span className="provider-icon google">G</span><span className="provider-name">Google Workspace OAuth</span><span className="provider-method">BYO OAuth client</span><span className="provider-state planned">Post-MVP · deferred</span></article>
          </div><p className="provider-note">Google Workspace App Password and Apps Script are the two supported Google connection methods in the v2.2 MVP. Microsoft 365 and BYO Google OAuth are shown for visibility but are not enabled for sending yet.</p></div>
          {field('Sender label',input(form.label,v=>setForm({...form,label:v}),{required:true,placeholder:'e.g. Primary Gmail'}))}
          {field('From name',input(form.senderName,v=>setForm({...form,senderName:v}),{required:true,placeholder:'LeadPulse'}))}
          {field('From email',input(form.senderEmail,v=>setForm({...form,senderEmail:v}),{required:true,type:'email',placeholder:'you@company.com'}))}
          {form.providerType==='custom_smtp'?<>
            {field('SMTP host',input(form.smtpHost,v=>setForm({...form,smtpHost:v}),{required:true,placeholder:'smtp.gmail.com'}))}
            {field('SMTP port',input(form.smtpPort,v=>setForm({...form,smtpPort:v}),{required:true,type:'number',min:1,max:65535}))}
            {field('SMTP username',input(form.smtpUser,v=>setForm({...form,smtpUser:v}),{required:true,autoComplete:'username'}))}
            {field('SMTP password / app password',input(form.smtpPassword,v=>setForm({...form,smtpPassword:v}),{required:true,type:'password',autoComplete:'new-password'}))}
            <label className="check-field"><input type="checkbox" checked={form.smtpSecure} onChange={e=>setForm({...form,smtpSecure:e.target.checked})}/> <span><strong>TLS on connect</strong><small>Enable for SMTP port 465. Leave off for 587 (STARTTLS).</small></span></label>
          </>:<>
            {field('Apps Script Web App URL',input(form.appsScriptUrl,v=>setForm({...form,appsScriptUrl:v}),{required:true,type:'url',placeholder:'https://script.google.com/...'}))}
            {field('Shared secret',input(form.appsScriptSecret,v=>setForm({...form,appsScriptSecret:v}),{required:true,type:'password',autoComplete:'new-password'}))}
            <div className="wide"><button type="button" className="text-button" onClick={()=>setShowCode(!showCode)}>{showCode?'Hide':'Show'} Apps Script Code.gs template</button>{showCode&&<pre className="code-block">{code}</pre>}</div>
          </>}
        </div>
        <div className="subsection"><h3>Reply and bounce inbox <span>IMAP</span></h3><p>Optional, but required to process replies and bounce messages automatically.</p></div>
        <div className="form-grid">
          {field('IMAP host',input(form.imapHost,v=>setForm({...form,imapHost:v}),{placeholder:'imap.gmail.com'}))}
          {field('IMAP port',input(form.imapPort,v=>setForm({...form,imapPort:v}),{type:'number',min:1,max:65535}))}
          {field('IMAP username',input(form.imapUser,v=>setForm({...form,imapUser:v}),{autoComplete:'username'}))}
          {field('IMAP password',input(form.imapPassword,v=>setForm({...form,imapPassword:v}),{type:'password',autoComplete:'new-password'}))}
        </div>
        <div className="subsection"><h3>Sending limits and pacing</h3><p>Defaults are prefilled; adjust to the provider's permitted sending limits.</p></div>
        <div className="form-grid three">
          {field('Daily limit',input(form.dailyLimit,v=>setForm({...form,dailyLimit:v}),{type:'number',min:1,max:100000,required:true}))}
          {field('Minimum delay (seconds)',input(form.minDelaySeconds,v=>setForm({...form,minDelaySeconds:v}),{type:'number',min:0,required:true}))}
          {field('Maximum random jitter (seconds)',input(form.maxJitterSeconds,v=>setForm({...form,maxJitterSeconds:v}),{type:'number',min:0,required:true}))}
        </div>
        <div className="form-actions"><button disabled={busy} className="button primary" type="submit">{busy?'Saving…':'Save sender'}</button></div>
      </form>
    </section>
    <style>{`
      .senders-page{max-width:1120px;margin:0 auto;padding:40px 28px 72px;color:#e5eaf3}
      .page-header{display:flex;flex-direction:column;gap:28px;margin-bottom:30px}.back-link{color:#a5b4fc;text-decoration:none;font-size:14px}.back-link:hover{text-decoration:underline}
      .eyebrow{font-size:11px;letter-spacing:.14em;font-weight:700;color:#8ea2c6;margin:0 0 8px}.page-header h1{font-size:clamp(30px,4vw,42px);line-height:1.12;margin:0;font-weight:750;letter-spacing:-.035em}.intro{color:#a9b6ca;margin:10px 0 0;font-size:15px;line-height:1.6}
      .panel{background:#111c2e;border:1px solid #26364d;border-radius:16px;padding:26px;margin:22px 0;box-shadow:0 12px 32px #02081730}.section-heading{display:flex;align-items:center;justify-content:space-between;gap:16px;margin-bottom:22px}.section-heading h2{font-size:23px;line-height:1.2;margin:0;font-weight:700}.section-copy{color:#9eacc1;font-size:14px;margin:8px 0 0}.count{background:#1d2d44;border:1px solid #334863;color:#c4d2e5;border-radius:999px;padding:7px 12px;font-size:12px;white-space:nowrap}
      .field-label{display:block;color:#cbd5e1;font-size:13px;font-weight:650;margin-bottom:10px}.provider-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}.provider-card{display:flex;flex-direction:column;align-items:flex-start;gap:7px;min-height:148px;padding:16px;text-align:left;border:1px solid #354760;border-radius:12px;background:#0b1423;color:#e5eaf3;cursor:pointer}.provider-card:hover:not(.deferred){border-color:#718ee8;background:#111f35}.provider-card.selected{border:2px solid #7895f4;background:#172743;padding:15px}.provider-card.deferred{cursor:not-allowed;opacity:.65}.provider-icon{display:grid;place-items:center;width:30px;height:30px;border-radius:8px;font-weight:800;font-size:15px}.provider-icon.google{background:#253a5a;color:#a9c4ff}.provider-icon.script{background:#253d31;color:#a8e4be}.provider-icon.smtp{background:#3a304c;color:#d6baff}.provider-icon.microsoft{background:#253a50;color:#9ac9f7}.provider-name{font-size:14px;font-weight:750}.provider-method{font-size:11px;color:#a6b4c9}.provider-state{margin-top:auto;font-size:10px;font-weight:750;letter-spacing:.02em}.provider-state.available{color:#8de0ae}.provider-state.planned{color:#e9bd78}.provider-note{font-size:12px;line-height:1.55;color:#9eacc1;margin:13px 0 0}.recipient-row{display:flex;align-items:end;gap:12px;max-width:620px}.field{display:flex;flex-direction:column;gap:8px;min-width:0;color:#cbd5e1;font-size:13px;font-weight:600}.field input,.field select{width:100%;height:44px;box-sizing:border-box;border:1px solid #3a4b64;border-radius:8px;background:#0b1423;color:#f3f6fb;padding:0 12px;font:400 14px Arial,sans-serif;outline:none}.field input:focus,.field select:focus{border-color:#7c9df5;box-shadow:0 0 0 3px #5578d522}.field input::placeholder{color:#718096}
      .button{border:0;border-radius:8px;padding:0 17px;height:44px;font-size:13px;font-weight:700;cursor:pointer;white-space:nowrap}.button:disabled{opacity:.55;cursor:wait}.primary{background:#5578e8;color:white}.primary:hover:not(:disabled){background:#4668d5}.secondary{background:#23334a;border:1px solid #3a4d68;color:#e3eaf5}.secondary:hover{background:#2b405c}
      .empty-state{margin-top:20px;padding:34px 20px;text-align:center;border:1px dashed #3a4b64;border-radius:12px;background:#0d1727}.empty-icon{display:grid;place-items:center;width:42px;height:42px;margin:0 auto 12px;border-radius:12px;background:#1c2d46;color:#a9c0ff;font-size:21px}.empty-state strong{font-size:15px}.empty-state p{font-size:13px;color:#99a8bd;margin:8px 0 0;line-height:1.5}
      .sender-list{display:grid;gap:12px}.sender-card{display:flex;align-items:center;justify-content:space-between;gap:18px;padding:17px;border:1px solid #2b3b52;border-radius:11px;background:#0d1727}.sender-info{display:grid;gap:5px;min-width:0}.sender-info strong{font-size:15px}.sender-info span,.sender-info small{font-size:12px;color:#a8b5c8;overflow-wrap:anywhere}.sender-info .error{color:#fca5a5}
      .form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:19px 20px}.form-grid.three{grid-template-columns:repeat(3,minmax(0,1fr))}.wide{grid-column:1/-1}.check-field{display:flex;align-items:flex-start;gap:10px;padding:10px 0;color:#dce5f2;font-size:13px}.check-field input{width:17px;height:17px;margin:2px 0 0;accent-color:#6e8df0}.check-field span{display:grid;gap:5px}.check-field small{color:#91a0b5;font-size:12px;line-height:1.4}
      .subsection{border-top:1px solid #2a3a50;margin:28px 0 17px;padding-top:22px}.subsection h3{font-size:16px;margin:0;font-weight:700}.subsection h3 span{font-size:10px;letter-spacing:.1em;background:#223550;color:#a9c2ef;border-radius:5px;padding:4px 7px;margin-left:7px}.subsection p{font-size:12px;color:#91a0b5;margin:6px 0 0}.form-actions{display:flex;justify-content:flex-end;border-top:1px solid #2a3a50;margin-top:26px;padding-top:20px}
      .notice{padding:13px 16px;border:1px solid #365a49;border-radius:9px;background:#10251f;color:#b8f3d4;font-size:13px}.text-button{background:none;border:0;padding:0;color:#a9c0ff;text-decoration:underline;cursor:pointer;font-size:13px}.code-block{white-space:pre;overflow:auto;padding:16px;border:1px solid #334155;border-radius:9px;background:#07101e;color:#d7e2f3;font-size:12px;line-height:1.55;margin-top:12px}
      @media(max-width:850px){.provider-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:700px){.provider-grid{grid-template-columns:1fr}.provider-card{min-height:120px}.senders-page{padding:25px 15px 48px}.panel{padding:18px 15px}.form-grid,.form-grid.three{grid-template-columns:1fr}.recipient-row{align-items:stretch;flex-direction:column}.sender-card{align-items:stretch;flex-direction:column}.sender-card .button{width:100%}.section-heading{align-items:flex-start}.count{font-size:11px}}
    `}</style>
  </main>;
}
