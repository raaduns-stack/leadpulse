import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { createDatabasePool } from '../../../db';
import { authenticateRequest } from '../../../auth';
import EnrichmentSettingsForm from './EnrichmentSettingsForm';

export const dynamic='force-dynamic';
export default async function EnrichmentSettingsPage(){
 const pool=createDatabasePool();let user;
 try{user=await authenticateRequest(pool,(await cookies()).toString());}catch{redirect('/login');}
 finally{await pool.end();}
 if(!user)redirect('/login');
 if(user.role!=='admin')redirect('/main');
 return <main style={{maxWidth:980,margin:'5vh auto',padding:24,background:'#020617',color:'#f8fafc',minHeight:'80vh'}}><p><a href="/main" style={{color:'#34d399'}}>← Main dashboard</a></p><EnrichmentSettingsForm/></main>;
}
