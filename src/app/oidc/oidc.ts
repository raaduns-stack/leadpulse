import { createHash, createSign, createVerify, randomBytes, createPublicKey } from 'node:crypto';
import type { Pool } from 'pg';
import { authenticateRequest } from '../../auth.ts';
import { createDatabasePool } from '../../db.ts';
export const ISSUER='https://leadspulse.uk/oidc';
export const CLIENT_ID=process.env.LISTMONK_OIDC_CLIENT_ID||'listmonk';
export const REDIRECT_URI='https://campaign.leadspulse.uk/auth/oidc';
export const PRIVATE_KEY=Buffer.from(process.env.LISTMONK_OIDC_PRIVATE_KEY_B64||'','base64').toString('utf8');
export const CLIENT_SECRET=process.env.LISTMONK_OIDC_CLIENT_SECRET||'';
export const noStore={'Cache-Control':'no-store, private',Pragma:'no-cache'};
export function signingKey(){if(!PRIVATE_KEY.includes('BEGIN PRIVATE KEY'))throw new Error('OIDC signing key is not configured');return PRIVATE_KEY;}
export function publicJwk(){return {...createPublicKey(signingKey()).export({format:'jwk'}),use:'sig',alg:'RS256',kid:'leadpulse-oidc-2026-01'};}
export function signJwt(payload:Record<string,unknown>){const h=Buffer.from(JSON.stringify({alg:'RS256',typ:'JWT',kid:'leadpulse-oidc-2026-01'})).toString('base64url'),b=Buffer.from(JSON.stringify(payload)).toString('base64url'),input=h+'.'+b,s=createSign('RSA-SHA256');s.update(input);s.end();return input+'.'+s.sign(signingKey()).toString('base64url');}
export function verifyJwt(token:string,audience:string):Record<string,any>|null{const p=token.split('.');if(p.length!==3)return null;try{const h=JSON.parse(Buffer.from(p[0],'base64url').toString()),c=JSON.parse(Buffer.from(p[1],'base64url').toString());if(h.alg!=='RS256'||h.kid!=='leadpulse-oidc-2026-01'||c.iss!==ISSUER||c.aud!==audience||c.exp<=Math.floor(Date.now()/1000))return null;const v=createVerify('RSA-SHA256');v.update(p[0]+'.'+p[1]);v.end();return v.verify(createPublicKey(signingKey()),Buffer.from(p[2],'base64url'))?c:null;}catch{return null;}}
export function bearer(r:Request){const h=r.headers.get('authorization')||'';return h.startsWith('Bearer ')?h.slice(7):null;}
export async function currentUser(r:Request){const p=createDatabasePool();try{return await authenticateRequest(p,r.headers.get('cookie'));}finally{await p.end();}}
export async function issueCode(p:Pool,userId:string,redirect:string,nonce:string|null){const code=randomBytes(32).toString('base64url');await p.query("INSERT INTO public.listmonk_oidc_codes(code_hash,user_id,redirect_uri,nonce,expires_at) VALUES($1,$2,$3,$4,NOW()+INTERVAL '90 seconds')",[createHash('sha256').update(code).digest('hex'),userId,redirect,nonce]);return code;}
