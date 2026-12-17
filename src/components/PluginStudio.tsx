"use client";
import { useEffect, useMemo, useState } from "react";
type Capability={key:string;label:string;description:string;risk:"low"|"medium"|"high";requiresApproval:boolean};
type Plugin={key:string;name:string;category:string;description:string;transport:string;capabilities:Capability[]};
type Integration={id:string;plugin_key:string;status:string};
type PluginPayload={catalog:Plugin[];integrations:Integration[]};
const categories:Record<string,string>={productivity:"Produktivität",development:"Entwicklung",infrastructure:"Infrastruktur",automation:"Automatisierung",research:"Recherche"};
async function fetchPluginCatalog(signal?:AbortSignal):Promise<PluginPayload>{
 const r=await fetch("/api/plugins",{cache:"no-store",signal});
 const d=await r.json();
 if(!r.ok)throw new Error(d.error??"Katalog konnte nicht geladen werden.");
 return {catalog:d.catalog??[],integrations:d.integrations??[]};
}
export default function PluginStudio(){
 const [catalog,setCatalog]=useState<Plugin[]>([]),[integrations,setIntegrations]=useState<Integration[]>([]);
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(""),[error,setError]=useState("");
 useEffect(()=>{
  const controller=new AbortController();
  void fetchPluginCatalog(controller.signal).then(({catalog,integrations})=>{
   setCatalog(catalog);setIntegrations(integrations);setError("");
  }).catch(e=>{
   if(e instanceof Error&&e.name==="AbortError")return;
   setError(e instanceof Error?e.message:"Unbekannter Fehler.");
  }).finally(()=>{
   if(!controller.signal.aborted)setLoading(false);
  });
  return()=>controller.abort();
 },[]);
 const registered=useMemo(()=>new Set(integrations.map(x=>x.plugin_key)),[integrations]);
 async function load(){
  try{const data=await fetchPluginCatalog();setCatalog(data.catalog);setIntegrations(data.integrations);setError("");}
  catch(e){setError(e instanceof Error?e.message:"Unbekannter Fehler.");}
 }
 async function register(key:string){setBusy(key);setError("");try{const r=await fetch("/api/plugins",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({pluginKey:key})});const d=await r.json();if(!r.ok)throw new Error(d.error??"Registrierung fehlgeschlagen.");await load();}catch(e){setError(e instanceof Error?e.message:"Unbekannter Fehler.");}finally{setBusy("");}}
 return <div className="space-y-8">
  <section className="rounded-2xl border border-violet-300/15 bg-[#0F0A26] p-6"><p className="text-xs font-semibold uppercase tracking-[0.2em] text-violet-300/70">CAPABILITY REGISTRY</p><h1 className="mt-3 text-3xl font-semibold">Plugin Studio</h1><p className="mt-3 max-w-3xl text-sm leading-relaxed text-violet-100/60">CTRLON ordnet Integrationen nach ihren Fähigkeiten. Die Mission Engine soll später passende, freigegebene Fähigkeiten selbst auswählen.</p><div className="mt-5 flex flex-wrap gap-2 text-xs"><span className="rounded-full border border-violet-300/20 px-3 py-1 text-violet-200">Modellunabhängig</span><span className="rounded-full border border-violet-300/20 px-3 py-1 text-violet-200">MCP · REST · Native</span><span className="rounded-full border border-violet-300/20 px-3 py-1 text-violet-200">Freigaben standardmäßig aktiv</span></div></section>
  {error&&<p role="alert" className="rounded-xl border border-red-400/20 p-4 text-sm text-red-200">{error}</p>}
  {loading?<p className="text-sm text-violet-100/50">Plugin-Katalog wird geladen …</p>:<div className="grid gap-4 lg:grid-cols-2">{catalog.map(p=><article key={p.key} className="rounded-2xl border border-violet-300/15 bg-[#0F0A26] p-5"><div className="flex items-start justify-between gap-3"><div><p className="text-[11px] uppercase tracking-wider text-violet-300/60">{categories[p.category]??p.category}</p><h2 className="mt-2 text-lg font-semibold">{p.name}</h2></div><span className="rounded-full border border-violet-300/20 px-2.5 py-1 text-[10px] text-violet-200">{registered.has(p.key)?"Vorgemerkt":"Verfügbar"}</span></div><p className="mt-3 text-sm text-violet-100/55">{p.description}</p><div className="mt-4 space-y-2">{p.capabilities.map(c=><div key={c.key} className="rounded-lg bg-[#090619] px-3 py-2"><div className="flex justify-between gap-2"><span className="text-sm text-violet-100/85">{c.label}</span><span className={`text-[10px] uppercase ${c.risk==="high"?"text-amber-300":c.risk==="medium"?"text-violet-300":"text-emerald-300"}`}>{c.risk==="high"?"Hoher Eingriff":c.risk==="medium"?"Mittlerer Eingriff":"Lesend"}</span></div><p className="mt-1 text-xs text-violet-100/40">{c.description}{c.requiresApproval?" · Freigabe erforderlich":""}</p></div>)}</div><button onClick={()=>void register(p.key)} disabled={registered.has(p.key)||busy===p.key} className="mt-5 w-full rounded-xl border border-violet-300/25 px-4 py-2.5 text-sm text-violet-100 hover:bg-violet-400/10 disabled:opacity-40">{registered.has(p.key)?"In Registry vorgemerkt":busy===p.key?"Wird vorgemerkt …":"Integration vormerken"}</button></article>)}</div>}
  <p className="text-xs leading-relaxed text-violet-100/40">Diese Version verwaltet Katalog und Vormerkungen. Sie führt keine externen Aktionen aus und speichert keine Zugangsdaten. Erst nach Authentifizierung, Prüfung und expliziter Freigabe wird eine Integration aktiviert.</p>
 </div>;
}
