'use client';
import { useEffect, useState } from 'react';

type Form = {
  filter_role_based_emails:boolean;reacher_enabled:boolean;reacher_endpoint_url:string;
  enrichment_provider:'searxng_smolagents'|'disabled';searxng_endpoint_url:string;smolagents_endpoint_url:string;
  enrichment_concurrency:number;enrichment_min_delay_seconds:number;enrichment_max_jitter_seconds:number;
  enrichment_daily_request_cap:number;enrichment_searxng_engines:string;enrichment_retry_limit:number;
  enrichment_timeout_seconds:number;proxy_urls:string;
};
const defaults:Form={filter_role_based_emails:false,reacher_enabled:true,reacher_endpoint_url:'http://127.0.0.1:8085/v0/check_email',
  enrichment_provider:'searxng_smolagents',searxng_endpoint_url:'http://searxng:8080/search?format=json',
  smolagents_endpoint_url:'http://127.0.0.1:8090/enrich',enrichment_concurrency:2,enrichment_min_delay_seconds:2,
  enrichment_max_jitter_seconds:5,enrichment_daily_request_cap:5000,enrichment_searxng_engines:'google,bing,duckduckgo',
  enrichment_retry_limit:2,enrichment_timeout_seconds:25,proxy_urls:''};
export default function EnrichmentSettingsForm(){
 const [form,setForm]=useState<Form>(defaults);const [message,setMessage]=useState('Loading settings…');const [saving,setSaving]=useState(false);
 useEffect(()=>{fetch('/api/settings/enrichment',{cache:'no-store'}).then(async r=>{if(!r.ok)throw new Error('Unable to load settings');const d=await r.json();setForm({...defaults,...d,enrichment_searxng_engines:(d.enrichment_searxng_engines??defaults.enrichment_searxng_engines).join(','),proxy_urls:(d.proxy_urls??[]).join('\n'),reacher_endpoint_url:d.reacher_endpoint_url??defaults.reacher_endpoint_url});setMessage('Settings loaded');}).catch(e=>setMessage(e.message));},[]);
 async function save(e:React.FormEvent){e.preventDefault();setSaving(true);setMessage('Saving…');try{const r=await fetch('/api/settings/enrichment',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({...form,enrichment_searxng_engines:form.enrichment_searxng_engines.split(',').map(x=>x.trim()).filter(Boolean),proxy_urls:form.proxy_urls.split(/\r?\n/).map(x=>x.trim()).filter(Boolean)})});const d=await r.json();if(!r.ok)throw new Error(d.error??'Save failed');setMessage(`Saved. SearXNG config synced; reload ${d.searxngReloaded?'completed':'will apply when the service is running'}.`);}catch(e){setMessage(e instanceof Error?e.message:'Save failed');}finally{setSaving(false);}}
 const field=(key:keyof Form,label:string,type='text')=><label style={{display:'grid',gap:6,fontSize:13,color:'#cbd5e1'}}>{label}<input type={type} value={String(form[key])} onChange={e=>setForm(p=>({...p,[key]:type==='number'?Number(e.target.value):e.target.value}))} style={{padding:9,border:'1px solid #475569',borderRadius:6,background:'#0f172a',color:'white'}} /></label>;
 return <form onSubmit={save} style={{display:'grid',gap:16,maxWidth:900}}>
  <h1 style={{fontSize:26,fontWeight:700}}>Gate 4 · Enrichment settings</h1>
  <p style={{color:'#94a3b8'}}>Local scrubbing, optional Reacher verification and self-hosted SearXNG + smolagents enrichment.</p>
  <div style={{display:'flex',gap:18,flexWrap:'wrap'}}>
   <label><input type="checkbox" checked={form.filter_role_based_emails} onChange={e=>setForm(p=>({...p,filter_role_based_emails:e.target.checked}))}/> Filter role-based addresses</label>
   <label><input type="checkbox" checked={form.reacher_enabled} onChange={e=>setForm(p=>({...p,reacher_enabled:e.target.checked}))}/> Enable optional Reacher verification</label>
  </div>
  {field('reacher_endpoint_url','Reacher endpoint')}
  <label style={{display:'grid',gap:6}}>Enrichment provider<select value={form.enrichment_provider} onChange={e=>setForm(p=>({...p,enrichment_provider:e.target.value as Form['enrichment_provider']}))}><option value="searxng_smolagents">SearXNG + smolagents</option><option value="disabled">Disabled</option></select></label>
  {field('searxng_endpoint_url','SearXNG endpoint')}{field('smolagents_endpoint_url','smolagents endpoint')}
  <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(180px,1fr))',gap:12}}>
   {field('enrichment_concurrency','Concurrency','number')}{field('enrichment_min_delay_seconds','Minimum delay (seconds)','number')}{field('enrichment_max_jitter_seconds','Maximum jitter (seconds)','number')}{field('enrichment_daily_request_cap','Daily request cap (0 = unlimited)','number')}{field('enrichment_retry_limit','Retry limit','number')}{field('enrichment_timeout_seconds','Timeout (seconds)','number')}
  </div>
  {field('enrichment_searxng_engines','SearXNG engines (comma-separated)')}
  <label style={{display:'grid',gap:6}}>Proxy pool (one URL per line)<textarea rows={5} value={form.proxy_urls} onChange={e=>setForm(p=>({...p,proxy_urls:e.target.value}))} style={{padding:9,border:'1px solid #475569',borderRadius:6,background:'#0f172a',color:'white'}}/></label>
  <div style={{display:'flex',gap:12,alignItems:'center'}}><button disabled={saving} style={{padding:'10px 18px',borderRadius:6,background:'#059669',color:'white',fontWeight:600}}>{saving?'Saving…':'Save Gate 4 settings'}</button><span style={{fontSize:12,color:'#94a3b8'}}>{message}</span></div>
 </form>;
}
