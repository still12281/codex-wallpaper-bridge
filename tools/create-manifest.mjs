import {writeFile} from 'node:fs/promises';
import path from 'node:path';
import {repoRoot,manifestEntries} from './release-files.mjs';
if(!process.argv.includes('--write'))throw Error('Use --write only after reviewing intended release files.');
const files=await manifestEntries();await writeFile(path.join(repoRoot,'release-manifest.json'),JSON.stringify({schemaVersion:2,hashFormat:'sha256 of installed bytes: UTF-8 LF, PS1/CS/ISS with BOM and CRLF, CMD CRLF, reviewed PNG raw',files},null,2)+'\n');console.log(JSON.stringify({manifestWritten:true,files:files.length}));
