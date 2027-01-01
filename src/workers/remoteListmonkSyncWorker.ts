import { runListmonkSyncWorker } from './listmonkSyncCommon.ts';
runListmonkSyncWorker('remote_mariadb').catch(error=>{process.stderr.write('Remote Listmonk sync worker failed: '+(error instanceof Error?error.message:'unknown error')+'\n');process.exitCode=1;});
