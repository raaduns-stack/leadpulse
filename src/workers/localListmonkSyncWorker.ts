import { runListmonkSyncWorker } from './listmonkSyncCommon.ts';
runListmonkSyncWorker('local_leadpulse').catch(error=>{process.stderr.write('Local Listmonk sync worker failed: '+(error instanceof Error?error.message:'unknown error')+'\n');process.exitCode=1;});
