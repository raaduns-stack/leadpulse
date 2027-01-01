'use client';
import { useCallback, useEffect, useState } from 'react';

type Sender = { id:number|string; label:string; sender_name:string; sender_email:string; reply_to_email?:string|null; provider_type:string; smtp_host?:string|null; smtp_port?:number; smtp_secure?:boolean; smtp_user?:string|null; smtp_password_configured?:boolean; apps_script_configured?:boolean; apps_script_url?:string|null; daily_limit:number; min_delay_seconds?:number; max_jitter_seconds?:number; is_active:boolean; health_status:string; sent_24h:number; last_error:string|null; imap_host?:string|null; imap_port?:number; imap_secure?:boolean; imap_user?:string|null; imap_password_configured?:boolean };
const empty = { providerType:'google_apps_script', label:'', senderName:'', senderEmail:'', replyToEmail:'', smtpHost:'smtp.gmail.com', smtpPort:'587', smtpSecure:false, smtpUser:'', smtpPassword:'', appsScriptUrl:'', appsScriptSecret:'', imapHost:'', imapPort:'993', imapSecure:true, imapUser:'', imapPassword:'', dailyLimit:'100', minDelaySeconds:'45', maxJitterSeconds:'30' };
export default function SendersConsole() {
  const [senders,setSenders] = useState<Sender[]>([]); const [form,setForm] = useState(empty); const [recipient,setRecipient] = useState(''); const [busy,setBusy] = useState(false); const [notice,setNotice] = useState(''); const [noticeError,setNoticeError] = useState(false); const [showCode,setShowCode] = useState(true); const [showAddSender,setShowAddSender] = useState(false); const [fullEditingSender,setFullEditingSender]=useState<Sender|null>(null); const [editingSender,setEditingSender]=useState<Sender|null>(null); const [imapForm,setImapForm]=useState({host:'',port:'993',user:'',password:'',secure:true});
  const load = useCallback(async()=>{ const r=await fetch('/api/campaign/senders',{cache:'no-store'}); if(r.ok){const data=await r.json();setSenders(data.senders??[]);} },[]);
  useEffect(()=>{void load();},[load]);
  const save = async(e:React.FormEvent)=>{e.preventDefault();setBusy(true);setNotice('');try{const r=await fetch('/api/campaign/senders',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(form)});const d=await r.json();if(!r.ok)throw new Error(d.error??'Save failed');setForm(empty);setShowAddSender(false);setNotice('Sender saved.');await load();}catch(e){setNotice(e instanceof Error?e.message:'Save failed');}finally{setBusy(false);}};
  const editSender = (s:Sender)=>{setFullEditingSender(s);setForm({providerType:s.provider_type,label:s.label,senderName:s.sender_name,senderEmail:s.sender_email,replyToEmail:s.reply_to_email??'',smtpHost:s.smtp_host??'',smtpPort:String(s.smtp_port??587),smtpSecure:s.smtp_secure===true,smtpUser:s.smtp_user??'',smtpPassword:'',appsScriptUrl:s.apps_script_url??'',appsScriptSecret:'',imapHost:s.imap_host??'',imapPort:String(s.imap_port??993),imapSecure:s.imap_secure!==false,imapUser:s.imap_user??'',imapPassword:'',dailyLimit:String(s.daily_limit),minDelaySeconds:String(s.min_delay_seconds??45),maxJitterSeconds:String(s.max_jitter_seconds??30)});setShowAddSender(false);setNotice('');setNoticeError(false);};
  const saveEdit = async(e:React.FormEvent)=>{e.preventDefault();if(!fullEditingSender)return;setBusy(true);setNotice('');setNoticeError(false);try{const r=await fetch('/api/campaign/senders',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({...form,action:'update_sender',senderId:String(fullEditingSender.id),smtpPasswordConfigured:fullEditingSender.smtp_password_configured===true,appsScriptConfigured:fullEditingSender.apps_script_configured===true,imapPasswordConfigured:fullEditingSender.imap_password_configured===true})});const d=await r.json();if(!r.ok)throw new Error(d.error??'Sender update failed');setFullEditingSender(null);setNotice('Sender settings updated.');await load();}catch(e){setNotice(e instanceof Error?e.message:'Sender update failed');setNoticeError(true);}finally{setBusy(false);}};
  const editImap = (s:Sender)=>{setEditingSender(s);setImapForm({host:s.imap_host??'',port:String(s.imap_port??993),user:s.imap_user??'',password:'',secure:s.imap_secure!==false});setNotice('');};
  const saveImap = async(e:React.FormEvent)=>{e.preventDefault();if(!editingSender)return;setBusy(true);setNotice('');setNoticeError(false);try{const r=await fetch('/api/campaign/senders',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify({senderId:String(editingSender.id),imapHost:imapForm.host,imapPort:Number(imapForm.port),imapUser:imapForm.user,imapPassword:imapForm.password,imapSecure:imapForm.secure})});const d=await r.json();if(!r.ok)throw new Error(d.error??'IMAP update failed');setEditingSender(null);setNotice('Reply and bounce inbox settings saved.');await load();}catch(e){setNotice(e instanceof Error?e.message:'IMAP update failed');setNoticeError(true);}finally{setBusy(false);}};
  const test = async(id:number)=>{if(!recipient.trim()){setNotice('Enter the test recipient email first.');return;}setBusy(true);setNotice('');setNoticeError(false);try{const r=await fetch('/api/campaign/senders/test',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({senderId:String(id),recipient:recipient.trim()})});const d=await r.json();if(!r.ok)throw new Error(d.error??'Test failed');setNotice('Test email accepted by sender.');await load();}catch(e){setNotice(e instanceof Error?e.message:'Test failed');setNoticeError(true);}finally{setBusy(false);}};
  const code = `// Keep this value identical to the Shared secret saved in LeadPulse.
const SHARED_SECRET = 'PASTE_THE_SAME_SECRET_IN_LEADPULSE';

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      throw new Error("Missing POST request body");
    }

    const data = JSON.parse(e.postData.contents);

    if (data.secret !== SHARED_SECRET) {
      return jsonResponse({
        status: "error",
        message: "Unauthorized"
      });
    }

    // LeadPulse sends the message text in data.text. data.body is retained as a
    // compatibility fallback for direct/manual webhook calls.
    const plainTextBody = data.text || data.body;
    if (!data.to || !data.subject || !plainTextBody) {
      throw new Error("Recipient, subject and plain-text body are required");
    }

    const options = {};
    if (data.senderName) options.name = data.senderName;
    if (data.cc) options.cc = data.cc;
    if (data.bcc) options.bcc = data.bcc;
    if (data.replyTo) options.replyTo = data.replyTo;

    // Deliberately send plain text only. Ignore LeadPulse's optional html field.
    GmailApp.sendEmail(data.to, data.subject, plainTextBody, options);

    return jsonResponse({
      status: "success",
      message: "Plain-text email sent successfully",
      format: "text"
    });
  } catch (err) {
    return jsonResponse({
      status: "error",
      message: String(err)
    });
  }
}

function jsonResponse(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}`;
  const field = (label:string, child:React.ReactNode, wide=false) => <label className={wide?'field wide':'field'}>{label}{child}</label>;
  const input = (value:string,onChange:(v:string)=>void,props:Record<string,unknown>={}) => <input value={value} onChange={e=>onChange(e.target.value)} {...props}/>;
  return <main className="senders-page">
    <header className="page-header"><a href="/main" className="back-link">← Main dashboard</a><div><p className="eyebrow">CAMPAIGN OPERATIONS</p><h1>Sender management</h1><p className="intro">Configure delivery accounts, reply and bounce inboxes, and sending limits.</p></div></header>
    {notice&&<p role="status" className={noticeError?'notice error-notice':'notice'}>{notice}</p>}
    <section className="panel">
      <div className="section-heading"><div><p className="eyebrow">DELIVERY ACCOUNTS</p><h2>Configured senders</h2></div><div className="heading-actions"><span className="count">{senders.length} configured</span><button type="button" className="button primary" onClick={()=>{setShowAddSender(true);setNotice('');}}>+ Add sender</button></div></div>
      <div className="recipient-row">{field('Test recipient',input(recipient,setRecipient,{type:'email',placeholder:'you@example.com'}))}<button type="button" className="button secondary" onClick={()=>void load()}>Refresh list</button></div>
      {senders.length===0?<div className="empty-state"><div className="empty-icon">✉</div><strong>No senders configured</strong><p>Add an SMTP or Google Apps Script account below to enable campaign dispatch.</p></div>:<div className="sender-list">{senders.map(s=><article key={s.id} className="sender-card"><div className="sender-info"><strong>{s.label}</strong><span>{s.sender_name} · {s.sender_email}</span><small>{s.health_status} · {s.is_active?'Active':'Inactive'} · {s.sent_24h}/{s.daily_limit} sent in rolling 24h</small>{s.last_error&&<small className="error">{s.last_error}</small>}</div><div className="sender-actions"><button disabled={busy} type="button" className="button secondary" onClick={()=>editSender(s)}>Edit sender</button><button disabled={busy} type="button" className="button secondary" onClick={()=>editImap(s)}>Edit reply inbox</button><button disabled={busy} type="button" className="button primary" onClick={()=>void test(Number(s.id))}>Test connection &amp; send email</button></div></article>)}</div>}
    </section>
    {editingSender&&<section className="panel" id="edit-sender-imap"><div className="section-heading"><div><p className="eyebrow">EXISTING ACCOUNT</p><h2>Reply and bounce inbox</h2><p className="section-copy">{editingSender.label} · {editingSender.sender_email}</p></div><button type="button" className="button secondary" onClick={()=>setEditingSender(null)}>Close</button></div><form onSubmit={saveImap}><div className="form-grid">{field('IMAP host',input(imapForm.host,v=>setImapForm({...imapForm,host:v}),{required:true,placeholder:'imap.gmail.com'}))}{field('IMAP port',input(imapForm.port,v=>setImapForm({...imapForm,port:v}),{required:true,type:'number',min:1,max:65535}))}{field('IMAP username',input(imapForm.user,v=>setImapForm({...imapForm,user:v}),{required:true,autoComplete:'username'}))}{field(editingSender.imap_password_configured?'New IMAP app password (leave blank to keep current)':'IMAP app password',input(imapForm.password,v=>setImapForm({...imapForm,password:v}),{required:!editingSender.imap_password_configured,type:'password',autoComplete:'new-password'}))}<label className="check-field"><input type="checkbox" checked={imapForm.secure} onChange={e=>setImapForm({...imapForm,secure:e.target.checked})}/> <span><strong>Secure IMAP (TLS)</strong></span></label></div><div className="form-actions"><button disabled={busy} className="button primary" type="submit">{busy?'Saving…':'Save inbox settings'}</button></div></form></section>}
    {(showAddSender||fullEditingSender)&&<section className="panel" id="add-sender-panel">
      <div className="section-heading"><div><p className="eyebrow">{fullEditingSender?'EXISTING ACCOUNT':'NEW ACCOUNT'}</p><h2>{fullEditingSender?'Edit sender settings':'Add sender'}</h2><p className="section-copy">{fullEditingSender?'Update sender identity, provider settings and sending limits. Leave password fields blank to retain saved credentials.':'Enter the account details. Passwords are encrypted before storage.'}</p></div></div>
      <form onSubmit={fullEditingSender?saveEdit:save}>
        <div className="form-grid">
          <div className="wide provider-section"><span className="field-label">Choose a sending service</span><div className="provider-grid">
            <button type="button" className={form.providerType==='google_apps_script'?'provider-card provider-featured selected':'provider-card provider-featured'} onClick={()=>setForm({...form,providerType:'google_apps_script'})}><span className="provider-state available">MVP · RECOMMENDED</span><span className="provider-icon script">⌘</span><span className="provider-name">Google Apps Script Web App</span><span className="provider-method">G Suite / Google Workspace · no SMTP app password required</span><span className="provider-action">Configure Web App →</span></button>
            <button type="button" className={form.providerType==='custom_smtp'&&form.smtpHost==='smtp.gmail.com'?'provider-card selected':'provider-card'} onClick={()=>setForm({...form,providerType:'custom_smtp',smtpHost:'smtp.gmail.com',smtpPort:'587',smtpSecure:false})}><span className="provider-icon google">G</span><span className="provider-name">Google Workspace SMTP</span><span className="provider-method">Google App Password</span><span className="provider-state available">Available now</span></button>
            <button type="button" className={form.providerType==='custom_smtp'&&form.smtpHost!=='smtp.gmail.com'?'provider-card selected':'provider-card'} onClick={()=>setForm({...form,providerType:'custom_smtp',smtpHost:'',smtpPort:'587',smtpSecure:false})}><span className="provider-icon smtp">✉</span><span className="provider-name">Other SMTP</span><span className="provider-method">Any compatible SMTP service</span><span className="provider-state available">Available now</span></button>
            <article className="provider-card deferred" aria-disabled="true"><span className="provider-icon microsoft">M</span><span className="provider-name">Microsoft 365</span><span className="provider-method">Entra ID · OAuth 2.0</span><span className="provider-state planned">Post-MVP · deferred</span></article>
            <article className="provider-card deferred" aria-disabled="true"><span className="provider-icon google">G</span><span className="provider-name">Google Workspace OAuth</span><span className="provider-method">BYO OAuth client</span><span className="provider-state planned">Post-MVP · deferred</span></article>
          </div><p className="provider-note">Google Workspace App Password and Apps Script are the two supported Google connection methods in the v2.2 MVP. Microsoft 365 and BYO Google OAuth are shown for visibility but are not enabled for sending yet.</p></div>
          <div className="wide subsection identity-heading"><h3>Sender identity</h3><p>Set the visible sender details and the address that should receive replies.</p></div>
          {field('Sender label',input(form.label,v=>setForm({...form,label:v}),{required:true,placeholder:'e.g. Primary Gmail'}))}
          {field('From name',input(form.senderName,v=>setForm({...form,senderName:v}),{required:true,placeholder:'LeadPulse'}))}
          {field('From email',input(form.senderEmail,v=>setForm({...form,senderEmail:v}),{required:true,type:'email',placeholder:'you@company.com'}))}
          {field('Reply-To email',input(form.replyToEmail,v=>setForm({...form,replyToEmail:v}),{type:'email',placeholder:'replies@company.com'}))}
          <p className="field-help">Optional. Replies go to this address; if blank, the From email is used.</p>
          {form.providerType==='google_apps_script'&&<div className="wide apps-script-guide"><div className="guide-heading"><span className="guide-icon">⌘</span><div><strong>Connect G Suite using an Apps Script Web App</strong><p>No SMTP server or Google App Password is required. Deploy the script in the sending Google account, then paste its Web App URL and shared secret below.</p></div></div><ol><li>Open <a href="https://script.google.com/home" target="_blank" rel="noreferrer">Google Apps Script</a> and create a new project.</li><li>Paste the supplied <strong>Code.gs</strong> template and set a private shared secret.</li><li>Deploy as a Web App, execute as your Google account, and allow access as required by your organisation.</li><li>Copy the deployed Web App URL and enter the same shared secret below.</li></ol><div className="guide-code-head"><strong>Code.gs template</strong><span>Copy into your Apps Script project</span></div><pre className="code-block">{code}</pre></div>}
          {form.providerType==='custom_smtp'?<>
            {field('SMTP host',input(form.smtpHost,v=>setForm({...form,smtpHost:v}),{required:true,placeholder:'smtp.gmail.com'}))}
            {field('SMTP port',input(form.smtpPort,v=>setForm({...form,smtpPort:v}),{required:true,type:'number',min:1,max:65535}))}
            {field('SMTP username',input(form.smtpUser,v=>setForm({...form,smtpUser:v}),{required:true,autoComplete:'username'}))}
            {field('SMTP password / app password',input(form.smtpPassword,v=>setForm({...form,smtpPassword:v}),{required:!fullEditingSender || (form.providerType==='custom_smtp'&&!fullEditingSender.smtp_password_configured),type:'password',autoComplete:'new-password',placeholder:fullEditingSender?'Leave blank to keep saved password':''}))}
            <label className="check-field"><input type="checkbox" checked={form.smtpSecure} onChange={e=>setForm({...form,smtpSecure:e.target.checked})}/> <span><strong>TLS on connect</strong><small>Enable for SMTP port 465. Leave off for 587 (STARTTLS).</small></span></label>
          </>:<>
            {field('Apps Script Web App URL',input(form.appsScriptUrl,v=>setForm({...form,appsScriptUrl:v}),{required:!fullEditingSender || (form.providerType==='google_apps_script'&&!fullEditingSender.apps_script_configured),type:'url',placeholder:fullEditingSender&&fullEditingSender.apps_script_configured?'Saved URL retained unless replaced':'https://script.google.com/...'}))}
            {field('Shared secret',input(form.appsScriptSecret,v=>setForm({...form,appsScriptSecret:v}),{required:!fullEditingSender || (form.providerType==='google_apps_script'&&!fullEditingSender.apps_script_configured),type:'password',autoComplete:'new-password',placeholder:fullEditingSender?'Leave blank to keep saved secret':''}))}
            <div className="wide"><button type="button" className="text-button" onClick={()=>setShowCode(!showCode)}>{showCode?'Hide':'Show'} Apps Script Code.gs template</button>{showCode&&<pre className="code-block">{code}</pre>}</div>
          </>}
        </div>
        <div className="subsection"><h3>Reply and bounce inbox <span>IMAP</span></h3><p>Optional, but required to process replies and bounce messages automatically.</p></div>
        <div className="form-grid">
          {field('IMAP host',input(form.imapHost,v=>setForm({...form,imapHost:v}),{placeholder:'imap.gmail.com'}))}
          {field('IMAP port',input(form.imapPort,v=>setForm({...form,imapPort:v}),{type:'number',min:1,max:65535}))}
          {field('IMAP username',input(form.imapUser,v=>setForm({...form,imapUser:v}),{autoComplete:'username'}))}
          {field('IMAP password',input(form.imapPassword,v=>setForm({...form,imapPassword:v}),{type:'password',autoComplete:'new-password',placeholder:fullEditingSender&&fullEditingSender.imap_password_configured?'Leave blank to keep saved password':''}))}
        </div>
        <div className="subsection"><h3>Sending limits and pacing</h3><p>Defaults are prefilled; adjust to the provider's permitted sending limits.</p></div>
        <div className="form-grid three">
          {field('Daily limit',input(form.dailyLimit,v=>setForm({...form,dailyLimit:v}),{type:'number',min:1,max:100000,required:true}))}
          {field('Minimum delay (seconds)',input(form.minDelaySeconds,v=>setForm({...form,minDelaySeconds:v}),{type:'number',min:0,required:true}))}
          {field('Maximum random jitter (seconds)',input(form.maxJitterSeconds,v=>setForm({...form,maxJitterSeconds:v}),{type:'number',min:0,required:true}))}
        </div>
        <div className="form-actions"><button disabled={busy} className="button primary" type="submit">{busy?'Saving…':fullEditingSender?'Save sender changes':'Save sender'}</button></div>
      </form>
    </section>}
    <style>{`
      .senders-page{max-width:1120px;margin:0 auto;padding:40px 28px 72px;color:#e5eaf3}
      .page-header{display:flex;flex-direction:column;gap:28px;margin-bottom:30px}.back-link{color:#a5b4fc;text-decoration:none;font-size:14px}.back-link:hover{text-decoration:underline}
      .eyebrow{font-size:11px;letter-spacing:.14em;font-weight:700;color:#8ea2c6;margin:0 0 8px}.page-header h1{font-size:clamp(30px,4vw,42px);line-height:1.12;margin:0;font-weight:750;letter-spacing:-.035em}.intro{color:#a9b6ca;margin:10px 0 0;font-size:15px;line-height:1.6}
      .panel{background:#111c2e;border:1px solid #26364d;border-radius:16px;padding:26px;margin:22px 0;box-shadow:0 12px 32px #02081730}.section-heading{display:flex;align-items:center;justify-content:space-between;gap:16px;margin-bottom:22px}.heading-actions{display:flex;align-items:center;gap:12px}.section-heading h2{font-size:23px;line-height:1.2;margin:0;font-weight:700}.section-copy{color:#9eacc1;font-size:14px;margin:8px 0 0}.count{background:#1d2d44;border:1px solid #334863;color:#c4d2e5;border-radius:999px;padding:7px 12px;font-size:12px;white-space:nowrap}
      .field-label{display:block;color:#cbd5e1;font-size:13px;font-weight:650;margin-bottom:10px}.provider-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}.provider-featured{grid-column:1/-1;min-height:164px}.identity-heading{margin:12px 0 0;padding-top:18px}.field-help{align-self:end;margin:0 0 3px;color:#91a0b5;font-size:12px;line-height:1.5}.provider-card{display:flex;flex-direction:column;align-items:flex-start;gap:7px;min-height:148px;padding:16px;text-align:left;border:1px solid #354760;border-radius:12px;background:#0b1423;color:#e5eaf3;cursor:pointer}.provider-card:hover:not(.deferred){border-color:#718ee8;background:#111f35}.provider-card.selected{border:2px solid #7895f4;background:#172743;padding:15px}.provider-card.deferred{cursor:not-allowed;opacity:.65}.provider-icon{display:grid;place-items:center;width:30px;height:30px;border-radius:8px;font-weight:800;font-size:15px}.provider-icon.google{background:#253a5a;color:#a9c4ff}.provider-icon.script{background:#253d31;color:#a8e4be}.provider-icon.smtp{background:#3a304c;color:#d6baff}.provider-icon.microsoft{background:#253a50;color:#9ac9f7}.provider-name{font-size:14px;font-weight:750}.provider-method{font-size:11px;color:#a6b4c9}.provider-state{margin-top:auto;font-size:10px;font-weight:750;letter-spacing:.02em}.provider-state.available{color:#8de0ae}.provider-state.planned{color:#e9bd78}.provider-note{font-size:12px;line-height:1.55;color:#9eacc1;margin:13px 0 0}.recipient-row{display:flex;align-items:end;gap:12px;max-width:620px}.field{display:flex;flex-direction:column;gap:8px;min-width:0;color:#cbd5e1;font-size:13px;font-weight:600}.field input,.field select{width:100%;height:44px;box-sizing:border-box;border:1px solid #3a4b64;border-radius:8px;background:#0b1423;color:#f3f6fb;padding:0 12px;font:400 14px Arial,sans-serif;outline:none}.field input:focus,.field select:focus{border-color:#7c9df5;box-shadow:0 0 0 3px #5578d522}.field input::placeholder{color:#718096}
      .button{border:0;border-radius:8px;padding:0 17px;height:44px;font-size:13px;font-weight:700;cursor:pointer;white-space:nowrap}.button:disabled{opacity:.55;cursor:wait}.primary{background:#5578e8;color:white}.primary:hover:not(:disabled){background:#4668d5}.secondary{background:#23334a;border:1px solid #3a4d68;color:#e3eaf5}.secondary:hover{background:#2b405c}
      .empty-state{margin-top:20px;padding:34px 20px;text-align:center;border:1px dashed #3a4b64;border-radius:12px;background:#0d1727}.empty-icon{display:grid;place-items:center;width:42px;height:42px;margin:0 auto 12px;border-radius:12px;background:#1c2d46;color:#a9c0ff;font-size:21px}.empty-state strong{font-size:15px}.empty-state p{font-size:13px;color:#99a8bd;margin:8px 0 0;line-height:1.5}
      .sender-list{display:grid;gap:12px}.sender-card{display:flex;align-items:center;justify-content:space-between;gap:18px;padding:17px;border:1px solid #2b3b52;border-radius:11px;background:#0d1727}.sender-actions{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.sender-info{display:grid;gap:5px;min-width:0}.sender-info strong{font-size:15px}.sender-info span,.sender-info small{font-size:12px;color:#a8b5c8;overflow-wrap:anywhere}.sender-info .error{color:#fca5a5}
      .form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:19px 20px}.form-grid.three{grid-template-columns:repeat(3,minmax(0,1fr))}.wide{grid-column:1/-1}.check-field{display:flex;align-items:flex-start;gap:10px;padding:10px 0;color:#dce5f2;font-size:13px}.check-field input{width:17px;height:17px;margin:2px 0 0;accent-color:#6e8df0}.check-field span{display:grid;gap:5px}.check-field small{color:#91a0b5;font-size:12px;line-height:1.4}
      .subsection{border-top:1px solid #2a3a50;margin:28px 0 17px;padding-top:22px}.subsection h3{font-size:16px;margin:0;font-weight:700}.subsection h3 span{font-size:10px;letter-spacing:.1em;background:#223550;color:#a9c2ef;border-radius:5px;padding:4px 7px;margin-left:7px}.subsection p{font-size:12px;color:#91a0b5;margin:6px 0 0}.form-actions{display:flex;justify-content:flex-end;border-top:1px solid #2a3a50;margin-top:26px;padding-top:20px}
      .notice.error-notice{border-color:#7f3b45;background:#2a151b;color:#fecaca}.notice{padding:13px 16px;border:1px solid #365a49;border-radius:9px;background:#10251f;color:#b8f3d4;font-size:13px}.text-button{background:none;border:0;padding:0;color:#a9c0ff;text-decoration:underline;cursor:pointer;font-size:13px}.code-block{white-space:pre;overflow:auto;padding:16px;border:1px solid #334155;border-radius:9px;background:#07101e;color:#d7e2f3;font-size:12px;line-height:1.55;margin-top:12px}
      @media(max-width:850px){.provider-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:700px){.provider-grid{grid-template-columns:1fr}.provider-featured{grid-column:auto}.provider-card{min-height:120px}.provider-featured{min-height:160px}.senders-page{padding:25px 15px 48px}.panel{padding:18px 15px}.form-grid,.form-grid.three{grid-template-columns:1fr}.recipient-row{align-items:stretch;flex-direction:column}.sender-card{align-items:stretch;flex-direction:column}.sender-card .button{width:100%}.sender-actions{flex-direction:column;align-items:stretch}.section-heading{align-items:flex-start}.heading-actions{align-items:flex-end;flex-direction:column;gap:8px}.count{font-size:11px}}
    `}</style>
  </main>;
}
