import {cookies} from 'next/headers';import {redirect} from 'next/navigation';import {authenticateRequest} from '../../auth';import {createDatabasePool} from '../../db';import DiscoveryConsole from './discovery-console';
export const dynamic='force-dynamic';
export default async function DiscoveryPage(){const p=createDatabasePool();let u;try{u=await authenticateRequest(p,(await cookies()).getAll().map(x=>`${x.name}=${x.value}`).join(';'));}catch{redirect('/login');}finally{await p.end();}if(!u)redirect('/login');if(u.role!=='admin')redirect('/main');return <DiscoveryConsole/>;}
