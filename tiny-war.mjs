import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline/promises';
import {fileURLToPath} from 'node:url';

const root=fileURLToPath(new URL('.',import.meta.url));
const menu=createInterface({input:process.stdin,output:process.stdout});
console.log('\nTiny War\n1. Lancer le jeu\n2. Lancer le jeu avec la console admin\n3. Quitter');
let choice;
try {
  choice=(await menu.question('Choisis 1, 2 ou 3 : ')).trim();
} catch {
  menu.close();
  process.exit(0);
}
menu.close();

if (choice==='3') process.exit(0);
if (choice!=='1' && choice!=='2') {
  console.error('Choix invalide. Relance le script et choisis 1, 2 ou 3.');
  process.exit(1);
}

const admin=choice==='2';
const port=process.env.PORT || (admin ? '4174' : '4173');
console.log(`\n${admin ? 'Jeu avec console admin' : 'Jeu'} : http://127.0.0.1:${port}/`);
console.log('Pour arreter le serveur, appuie sur Ctrl+C dans cette fenetre.');
const server=spawn(process.execPath,admin ? ['--watch','dev/admin/server.mjs'] : ['server.mjs'],{
  cwd:root,
  stdio:'inherit'
});
// The child receives Ctrl+C in the same terminal. Keep the launcher alive until it exits.
process.on('SIGINT',()=>{});
server.on('error',error=>{
  console.error('Impossible de lancer le serveur :',error.message);
  process.exitCode=1;
});
server.on('exit',(code,signal)=>{
  console.log('\nLe serveur est arrete.');
  if (!signal && code!==0) process.exitCode=code;
});
