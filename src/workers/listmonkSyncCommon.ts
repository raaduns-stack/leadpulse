import { getListmonkLists, upsertListmonkSubscriber } from '../services/listmonk.ts';

const aliases: Record<string,string> = {
  usa:'United States', us:'United States', 'united states of america':'United States',
  uk:'United Kingdom', gb:'United Kingdom', uae:'United Arab Emirates',
  za:'South Africa', rsa:'South Africa', ca:'Canada', au:'Australia',
  nz:'New Zealand', de:'Germany', fr:'France', es:'Spain', it:'Italy',
  nl:'Netherlands', be:'Belgium', ie:'Ireland', in:'India', sg:'Singapore',
  br:'Brazil', mx:'Mexico', jp:'Japan', cn:'China', kr:'South Korea',
  ch:'Switzerland', se:'Sweden', no:'Norway', dk:'Denmark', fi:'Finland',
  pl:'Poland', pt:'Portugal', at:'Austria', ae:'United Arab Emirates',
};

export function normalizeCountryName(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const raw=value.trim().replace(/[_-]+/g,' ').replace(/\s+/g,' ');
  const key=raw.toLowerCase();
  if (aliases[key]) return aliases[key];
  if (/^[a-z]{2}$/i.test(raw)) {
    try {
      const label=new Intl.DisplayNames(['en'],{type:'region'}).of(raw.toUpperCase());
      if (label && label !== raw.toUpperCase()) return label;
    } catch {}
  }
  return raw.replace(/\b\w/g,letter=>letter.toUpperCase());
}

export async function targetListIds(countryValue: unknown): Promise<number[]> {
  const lists=await getListmonkLists();
  const general=lists.find(list=>list.name.trim().toLowerCase()==='general');
  if (!general) throw new Error('Required Listmonk list "General" is missing');
  const country=normalizeCountryName(countryValue);
  if (!country) return [general.id];
  const target=lists.find(list=>list.name.trim().toLowerCase()===country.toLowerCase());
  if (!target) throw new Error('Required country Listmonk list is missing: '+country);
  return target.id===general.id?[general.id]:[general.id,target.id];
}

export async function upsertSubscriberToLists(input:{
  email:string;name:string;country:unknown;attribs:Record<string,string|number|null>;
}):Promise<number>{
  const ids=await targetListIds(input.country);
  let subscriberId=0;
  for(const listId of ids){
    subscriberId=await upsertListmonkSubscriber({
      email:input.email,name:input.name,listId,
      attribs:{...input.attribs,country:normalizeCountryName(input.country)},
    });
  }
  return subscriberId;
}

export function normalizedEmail(value:unknown):string|null{
  if(typeof value!=='string')return null;
  const email=value.trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)?email:null;
}
