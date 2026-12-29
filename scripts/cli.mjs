#!/usr/bin/env node
import {existsSync} from 'node:fs';
import {writeFile} from 'node:fs/promises';
import path from 'node:path';
import {
    applyInstall,
    applyUninstall,
    auditRepository,
    buildPackManifest,
    createCheckpoint,
    detectRepository,
    discoverContext,
    initMemory,
    listAssets,
    listAvailablePacks,
    listAvailableProfiles,
    listDomains,
    listLearningCandidates,
    loadPackageMeta,
    promoteLearningCandidate,
    readAssetMarkdown,
    readLlmsTxt,
    readMasterPrompt,
    recordLearningCandidate,
    renderAssuranceMarkdown,
    repairInstall,
    rollbackInstall,
    runDetectedCommands,
    routeContext,
    runDoctor,
    saveMemoryEntry,
    scaffoldSkill,
    scoreRepository,
    searchMemory,
    validateRepositoryGovernance,
    verifyPackManifest
} from './api.mjs';

const args = process.argv.slice(2);
const command = args[0] || 'help';

function readFlag(name) {
    const index = args.indexOf(name);
    if (index === -1) return undefined;
    return args[index + 1];
}

function hasFlag(name) {
    return args.includes(name);
}

function positionalArgs() {
    const values = [];
    for (let i = 1; i < args.length; i += 1) {
        const arg = args[i];
        if (arg.startsWith('--')) {
            if (!['--json', '--dry-run', '--force', '--approve', '--help', '-h', '--version', '-v'].includes(arg)) {
                i += 1;
            }
            continue;
        }
        values.push(arg);
    }
    return values;
}

function printHelp(version) {
    console.log(`KronForge v${version} — Universal Agents-First Engineering Framework

Uso — Conocimiento y catálogo:
  kronforge prompt                                     Imprime el prompt maestro canónico
  kronforge list [--domain <id>] [--type <t>] [--json] Lista activos del catálogo
  kronforge show <asset-id>                            Imprime el Markdown canónico de un activo
  kronforge domains [--json]                           Lista los dominios del framework
  kronforge packs [--json]                             Lista perfiles y packs de ingeniería disponibles
  kronforge llms                                       Imprime llms.txt

Uso — Operación sobre repositorios:
  kronforge detect [dir] [--json]                      Detecta stack, comandos, CI y agentes
  kronforge detect [dir] --run test,lint [--dry-run]   Ejecuta esos comandos detectados y anota el resultado
  kronforge context [dir] [--task <t>] [--budget <n>]  Descubre contexto y enruta por presupuesto de tokens
  kronforge init [dir] [--profile <p>] [--adapters a,b] [--dry-run] [--force] [--json]
  kronforge install <pack...> [--dir <dir>] [--dry-run] [--force] [--json]
  kronforge update [dir] [--dry-run] [--force] [--json]
  kronforge uninstall <pack...> [--dir <dir>] [--dry-run] [--force] [--json]
  kronforge rollback [dir] [--dry-run] [--json]
  kronforge repair [dir] [--dry-run] [--force] [--json] Restaura archivos gestionados ausentes sin pisar deriva
  kronforge doctor [dir] [--json]                      Verifica integridad del lock y deriva local
  kronforge memory save --title <t> --content <c> [--evidence <e>]   Guarda una nota sin pisar otras
  kronforge memory search <texto> [--dir <dir>]        Busca notas que contengan todas las palabras
  kronforge memory checkpoint [--label <l>] [--status VERIFIED --evidence <e>]
  kronforge learn record|list|promote <id> --approve [--approved-by <nombre>] [--dir <dir>]
  kronforge validate [dir] [--json]                    Valida gobernanza, secretos, skills y lock SHA-256
  kronforge score [dir] [--json]                       Calcula el Engineering Score universal (0-100)
  kronforge audit [dir] [--json]                       Ejecuta auditoría integral con evidencia AFP-004
  kronforge report [dir] [--format md|json] [--out f]  Genera reporte verificable de madurez y evidencia

Uso — Ecosystem Builders:
  kronforge skill new <name> [--dir <dir>] [--json]    Crea una Agent Skill conforme a agentskills.io
  kronforge pack build <dir> --id <id> --version <v>   Genera pack-manifest.json con digests SHA-256
  kronforge pack verify <dir> [--manifest <file>]      Verifica integridad SHA-256 de un pack local

Opciones generales:
  kronforge --version                                  Muestra la versión instalada
  kronforge --help                                     Muestra esta ayuda
`);
}

const CONFLICTS = {
    'modified-locally': 'se conserva tu versión y no se actualiza. Con --force se reemplaza lo de KronForge.',
    'unmanaged-existing-file': 'ya existía con otro contenido y se conserva. Con --force se reemplaza.',
    'block-removed': 'quitaste el bloque de KronForge y se respeta. Con --force vuelve.',
    'broken-block': 'las marcas kronforge:inicio y kronforge:fin están incompletas o repetidas. Deja una sola pareja, o ninguna.',
    'not-a-regular-file': 'es un enlace simbólico o una carpeta y no se toca.',
    'not-text': 'no es un archivo de texto que KronForge pueda editar y no se toca.'
};

function printPlanSummary(result) {
    const {plan} = result;
    const mode = result.dryRun ? 'DRY-RUN (sin escritura)' : 'APLICADO';
    console.log(`KronForge ${plan.operation} [${mode}] · perfil: ${plan.profile || 'custom'}`);
    console.log(`  crear: ${plan.summary.create} · actualizar: ${plan.summary.update} · retirar: ${plan.summary.remove} · sin cambios: ${plan.summary.unchanged} · conflictos: ${plan.summary.conflict}`);
    for (const kept of plan.preserved) {
        if (kept.reason === 'team-skill') console.log(`  · Se conserva el skill del equipo: ${kept.target}`);
        else console.log(`  · Se conserva por sus cambios locales y deja de actualizarse: ${kept.target}`);
    }
    for (const conflict of plan.conflicts) {
        console.log(`  · ${conflict.target}: ${CONFLICTS[conflict.reason]}`);
    }
}

try {
    const pkg = await loadPackageMeta();
    const positionals = positionalArgs();
    const asJson = hasFlag('--json');
    const dryRun = hasFlag('--dry-run');
    const force = hasFlag('--force');

    if (command === '--version' || command === '-v' || command === 'version') {
        console.log(pkg.version);
    } else if (command === '--help' || command === '-h' || command === 'help') {
        printHelp(pkg.version);
    } else if (command === 'prompt') {
        process.stdout.write(await readMasterPrompt());
    } else if (command === 'llms') {
        process.stdout.write(await readLlmsTxt());
    } else if (command === 'domains') {
        const domains = await listDomains();
        if (asJson) {
            console.log(JSON.stringify(domains, null, 2));
        } else {
            for (const domain of domains) console.log(`${domain.id}\t${domain.title}`);
        }
    } else if (command === 'packs') {
        const payload = {profiles: listAvailableProfiles(), packs: listAvailablePacks()};
        if (asJson) {
            console.log(JSON.stringify(payload, null, 2));
        } else {
            console.log('Perfiles:');
            for (const profile of payload.profiles) {
                console.log(`  ${profile.id}\t${profile.title} (${profile.packs.join(', ')})`);
            }
            console.log('\nPacks de ingeniería:');
            for (const pack of payload.packs) {
                console.log(`  ${pack.id}\t[${pack.fileCount} archivos]\t${pack.title}`);
            }
        }
    } else if (command === 'list') {
        const assets = await listAssets({
            domain: readFlag('--domain'),
            type: readFlag('--type'),
            status: readFlag('--status'),
            tag: readFlag('--tag'),
            query: readFlag('--query')
        });
        if (asJson) {
            console.log(JSON.stringify(assets, null, 2));
        } else {
            for (const asset of assets) {
                console.log(`${asset.id}\t[${asset.type}]\t${asset.domain}\t${asset.title}`);
            }
        }
    } else if (command === 'show') {
        const id = positionals[0];
        if (!id) {
            console.error('Error: indica el ID del activo. Ejemplo: kronforge show <asset-id>');
            process.exitCode = 1;
        } else {
            process.stdout.write(await readAssetMarkdown(id));
        }
    } else if (command === 'detect' && hasFlag('--run')) {
        const names = (readFlag('--run') || '').split(',').map((name) => name.trim()).filter((name) => name && !name.startsWith('--'));
        // Con --json, la salida de los comandos va a stderr para no mezclarla con el resultado.
        const result = await runDetectedCommands(readFlag('--dir') || positionals[0] || process.cwd(), {names, dryRun, stdio: ['ignore', asJson ? 2 : 1, 2]});
        if (asJson) {
            console.log(JSON.stringify(result, null, 2));
        } else {
            console.log(`KronForge detect --run [${dryRun ? 'DRY-RUN (sin ejecutar)' : 'EJECUTADO'}]`);
            for (const run of result.runs) console.log(`  ${dryRun ? '·' : run.ok ? '✓' : '✗'} ${run.path === '.' ? '' : `${run.path}/ · `}${run.name}: ${run.command}${dryRun || run.ok ? '' : ` (código ${run.exitCode})`}`);
            if (!result.runs.length) console.log('  No se detectó ningún comando con ese nombre.');
            if (result.recorded) console.log('  Resultado anotado. `kronforge update` lo lleva al bloque de AGENTS.md si ese archivo lo creó KronForge.');
        }
        if (!result.runs.length || result.runs.some((run) => run.ok === false)) process.exitCode = 1;
    } else if (command === 'detect') {
        const report = await detectRepository(readFlag('--dir') || positionals[0] || process.cwd());
        if (asJson) {
            console.log(JSON.stringify(report, null, 2));
        } else {
            console.log(`Repositorio: ${report.name} (${report.root})`);
            console.log(`  Lenguajes: ${report.languages.join(', ') || 'ninguno detectado'}`);
            console.log(`  Gestores:  ${report.packageManagers.join(', ') || 'ninguno detectado'}`);
            for (const item of [{path: '.', commands: report.commands}, ...report.packages]) {
                for (const [name, command] of Object.entries(item.commands)) {
                    const run = report.commandRuns.find((entry) => entry.path === item.path && entry.name === name);
                    console.log(`  Comando:   ${item.path === '.' ? '' : `${item.path}/ · `}${name}: ${command} [${!run ? 'sin ejecutar' : run.ok ? `ejecutado con éxito el ${run.at}` : `falló el ${run.at}`}]`);
                }
            }
            console.log(`  Agentes:   ${report.agentFiles.join(', ') || 'ninguno detectado'}`);
            console.log(`  Perfil recomendado: ${report.recommendations.profile}`);
            console.log(`  Packs recomendados: ${report.recommendations.packs.join(', ')}`);
        }
    } else if (command === 'init') {
        const dir = readFlag('--dir') || positionals[0] || process.cwd();
        const adaptersRaw = readFlag('--adapters');
        const adapters = adaptersRaw ? adaptersRaw.split(',').map((item) => item.trim()).filter(Boolean) : undefined;
        const result = await applyInstall(dir, {
            init: true,
            profile: readFlag('--profile'),
            adapters,
            dryRun,
            force
        });
        if (asJson) console.log(JSON.stringify(result, null, 2));
        else printPlanSummary(result);
    } else if (command === 'install') {
        const dir = readFlag('--dir') || process.cwd();
        if (!positionals.length) {
            console.error('Error: indica al menos un pack. Ejemplo: kronforge install security testing');
            process.exitCode = 1;
        } else {
            const result = await applyInstall(dir, {packs: positionals, dryRun, force});
            if (asJson) console.log(JSON.stringify(result, null, 2));
            else printPlanSummary(result);
        }
    } else if (command === 'update') {
        const dir = readFlag('--dir') || positionals[0] || process.cwd();
        const result = await applyInstall(dir, {update: true, dryRun, force});
        if (asJson) console.log(JSON.stringify(result, null, 2));
        else printPlanSummary(result);
    } else if (command === 'uninstall') {
        const dir = readFlag('--dir') || process.cwd();
        if (!positionals.length) {
            console.error('Error: indica al menos un pack a desinstalar. Ejemplo: kronforge uninstall security');
            process.exitCode = 1;
        } else {
            const result = await applyUninstall(dir, positionals, {dryRun, force});
            if (asJson) console.log(JSON.stringify(result, null, 2));
            else {
                console.log(`KronForge uninstall [${result.dryRun ? 'DRY-RUN' : 'APLICADO'}]`);
                console.log(`  eliminados: ${result.plan.operations.filter((op) => op.action === 'remove').length} · preservados por cambios locales: ${result.plan.preserved.length}`);
                for (const kept of result.plan.preserved) console.log(`  · Se conserva: ${kept.target}`);
            }
        }
    } else if (command === 'rollback') {
        const dir = readFlag('--dir') || positionals[0] || process.cwd();
        const result = await rollbackInstall(dir, {dryRun});
        if (asJson) console.log(JSON.stringify(result, null, 2));
        else {
            console.log(`KronForge rollback [${result.dryRun ? 'DRY-RUN' : 'RESTAURADO'}] · snapshot: ${result.snapshotId}`);
            for (const kept of result.preserved || []) console.log(`  · Se conserva por sus cambios locales: ${kept.target}`);
        }
    } else if (command === 'context') {
        const dir = readFlag('--dir') || positionals[0] || process.cwd();
        const task = readFlag('--task');
        const budget = readFlag('--budget');
        const payload = task || budget
            ? await routeContext(dir, {task, budget: budget ? Number(budget) : undefined})
            : await discoverContext(dir);
        if (asJson) {
            console.log(JSON.stringify(payload, null, 2));
        } else if (payload.selected) {
            console.log(`Context routing · presupuesto: ${payload.budget} tokens · usados: ${payload.usedTokens} · ahorrados: ${payload.savedTokens}`);
            for (const item of payload.selected) {
                console.log(`  [+] ${item.path} (${item.tier}, ~${item.estimatedTokens} tokens)`);
            }
            if (payload.deferred.length) {
                console.log(`  Diferidos bajo demanda: ${payload.deferred.length} archivos`);
            }
        } else {
            console.log(`Context discovery · archivos: ${payload.summary.totalFiles} · tokens estimados: ${payload.summary.totalEstimatedTokens} (Tier 1: ${payload.summary.tier1Tokens})`);
            for (const warning of payload.warnings) {
                console.log(`  [WARN] ${warning.code}: ${warning.message}`);
            }
        }
    } else if (command === 'validate') {
        const dir = readFlag('--dir') || positionals[0] || process.cwd();
        const report = await validateRepositoryGovernance(dir);
        if (asJson) {
            console.log(JSON.stringify(report, null, 2));
        } else {
            console.log(`KronForge validate · estado: ${report.status} · errores: ${report.summary.errors} · advertencias: ${report.summary.warnings}`);
            for (const err of report.errors) console.error(`  [ERROR] ${err.code}: ${err.message}`);
            for (const warn of report.warnings) console.log(`  [WARN]  ${warn.code}: ${warn.message}`);
        }
        if (report.status !== 'PASS') process.exitCode = 1;
    } else if (command === 'score') {
        const dir = readFlag('--dir') || positionals[0] || process.cwd();
        const report = await scoreRepository(dir);
        if (asJson) {
            console.log(JSON.stringify(report, null, 2));
        } else {
            console.log(`KronForge Engineering Score — ${report.repository}: ${report.total}/100 · Nivel ${report.grade} (${report.verdict})`);
            for (const dim of report.dimensions) {
                const missing = dim.criteria.filter((item) => !item.passed).map((item) => item.label);
                console.log(`  ${String(dim.score).padStart(2, ' ')}/${dim.max}  ${dim.name}${missing.length ? ` · falta: ${missing.join('; ')}` : ''}`);
            }
        }
        if (report.verdict === 'FAIL') process.exitCode = 1;
    } else if (command === 'audit') {
        const dir = readFlag('--dir') || positionals[0] || process.cwd();
        const audit = await auditRepository(dir);
        if (asJson) {
            console.log(JSON.stringify(audit, null, 2));
        } else {
            console.log(renderAssuranceMarkdown(audit));
        }
        if (audit.verdict === 'FAIL') process.exitCode = 1;
    } else if (command === 'report') {
        const dir = readFlag('--dir') || positionals[0] || process.cwd();
        const format = (readFlag('--format') || (asJson ? 'json' : 'md')).toLowerCase();
        const outPath = readFlag('--out');
        const audit = await auditRepository(dir);
        const output = format === 'json'
            ? `${JSON.stringify(audit, null, 2)}\n`
            : renderAssuranceMarkdown(audit);
        if (outPath) {
            await writeFile(outPath, output, 'utf8');
            console.log(`Reporte generado en ${outPath} (SHA-256: ${audit.digestSha256})`);
        } else {
            process.stdout.write(output);
        }
    } else if (command === 'skill') {
        const sub = positionals[0];
        const name = positionals[1];
        if (sub !== 'new' || !name) {
            console.error('Uso: kronforge skill new <name> [--dir <dir>] [--title "..."] [--summary "..."] [--json]');
            process.exitCode = 1;
        } else {
            const res = await scaffoldSkill(readFlag('--dir') || process.cwd(), {
                name,
                title: readFlag('--title'),
                summary: readFlag('--summary')
            });
            if (asJson) console.log(JSON.stringify(res, null, 2));
            else console.log(`Skill creada: ${res.path} (SHA-256: ${res.sha256})`);
        }
    } else if (command === 'pack') {
        const sub = positionals[0];
        const dir = positionals[1] || readFlag('--dir') || process.cwd();
        if (sub === 'build') {
            const res = await buildPackManifest(dir, {
                id: readFlag('--id'),
                version: readFlag('--version') || '1.0.0',
                license: readFlag('--license'),
                sourceUri: readFlag('--source'),
                revision: readFlag('--revision'),
                out: readFlag('--out')
            });
            if (asJson) console.log(JSON.stringify(res, null, 2));
            else console.log(`Manifiesto generado: ${res.manifestPath} (${res.fileCount} archivos · SHA-256: ${res.manifestSha256})`);
        } else if (sub === 'verify') {
            const res = await verifyPackManifest(dir, readFlag('--manifest'));
            if (asJson) console.log(JSON.stringify(res, null, 2));
            else console.log(`Pack ${res.id}@${res.version}: ${res.status} (${res.checkedFiles} archivos · ${res.errors.length} errores)`);
            if (res.status !== 'PASS') process.exitCode = 1;
        } else {
            console.error('Uso: kronforge pack build|verify <dir> [--id <id>] [--version <v>] [--json]');
            process.exitCode = 1;
        }
    } else if (command === 'repair') {
        const dir = readFlag('--dir') || positionals[0] || process.cwd();
        const result = await repairInstall(dir, {dryRun, force});
        if (asJson) console.log(JSON.stringify(result, null, 2));
        else console.log(`KronForge repair [${result.dryRun ? 'DRY-RUN' : result.repaired ? 'REPARADO' : 'SIN CAMBIOS'}] · ausentes: ${result.missing.length} · deriva: ${result.drifted.length}`);
    } else if (command === 'memory') {
        const sub = positionals[0];
        const dir = readFlag('--dir') || positionals[1] || process.cwd();
        if (sub === 'init') {
            const res = await initMemory(dir);
            if (asJson) console.log(JSON.stringify(res, null, 2));
            else console.log(`Memoria inicializada en ${res.memoryDir} y ${res.checkpointsDir}`);
        } else if (sub === 'save') {
            const tagsRaw = readFlag('--tags');
            const res = await saveMemoryEntry(dir, {
                title: readFlag('--title'),
                content: readFlag('--content'),
                evidence: readFlag('--evidence'),
                tags: tagsRaw ? tagsRaw.split(',').map((t) => t.trim()).filter(Boolean) : []
            });
            if (asJson) console.log(JSON.stringify(res, null, 2));
            else console.log(`Nota guardada: ${res.path}`);
        } else if (sub === 'search') {
            // `search <texto>` busca en la carpeta actual; `search <carpeta> <texto>` sigue funcionando.
            const words = positionals.slice(1);
            const folder = !readFlag('--dir') && words.length && existsSync(path.join(words[0], '.kronforge', 'memory')) ? words.shift() : null;
            const query = readFlag('--query') || words.join(' ');
            const res = await searchMemory(readFlag('--dir') || folder || process.cwd(), query);
            if (asJson) console.log(JSON.stringify(res, null, 2));
            else if (!res.matches.length) console.error(query ? `Ninguna nota de memoria contiene: ${query}` : 'No hay notas de memoria.');
            else for (const m of res.matches) console.log(`${m.path}\t${m.preview}`);
        } else if (sub === 'checkpoint') {
            const res = await createCheckpoint(dir, {
                label: readFlag('--label') || 'checkpoint',
                notes: readFlag('--notes') || '',
                status: readFlag('--status')?.toUpperCase(),
                evidence: readFlag('--evidence')
            });
            if (asJson) console.log(JSON.stringify(res, null, 2));
            else console.log(`Checkpoint creado: ${res.path} · ${res.status === 'VERIFIED' ? 'verificado con evidencia' : 'sin verificar'} (SHA-256: ${res.sha256})`);
        } else {
            console.error('Uso: kronforge memory init|save|search|checkpoint [dir] [--json]');
            process.exitCode = 1;
        }
    } else if (command === 'learn') {
        const sub = positionals[0];
        const dir = readFlag('--dir') || process.cwd();
        if (sub === 'record') {
            const res = await recordLearningCandidate(dir, {
                title: readFlag('--title'),
                lesson: readFlag('--lesson'),
                evidence: readFlag('--evidence')
            });
            if (asJson) console.log(JSON.stringify(res, null, 2));
            else console.log(`Candidato registrado en cuarentena: ${res.id} (status: ${res.status}, trusted: ${res.trusted})`);
        } else if (sub === 'list') {
            const res = await listLearningCandidates(dir);
            if (asJson) console.log(JSON.stringify(res, null, 2));
            else for (const c of res.candidates) console.log(`${c.id}\t[${c.status}]\t${c.title}`);
        } else if (sub === 'promote') {
            const id = positionals[1];
            const res = await promoteLearningCandidate(dir, id, {approved: hasFlag('--approve'), approvedBy: readFlag('--approved-by')});
            if (asJson) console.log(JSON.stringify(res, null, 2));
            else console.log(`Aprendizaje promovido: ${res.memoryPath} · ${res.candidate.approvedBy ? `revisado por ${res.candidate.approvedBy}` : 'sin constancia de quién lo revisó (--approved-by <nombre>)'}`);
        } else {
            console.error('Uso: kronforge learn record|list|promote [id] [--dir <dir>] [--approve] [--json]');
            process.exitCode = 1;
        }
    } else if (command === 'doctor') {
        const dir = readFlag('--dir') || positionals[0] || process.cwd();
        const report = await runDoctor(dir);
        if (asJson) {
            console.log(JSON.stringify(report, null, 2));
        } else {
            console.log(`KronForge doctor · estado: ${report.healthy ? 'OK' : 'CON ERRORES'} · perfil: ${report.profile || 'no inicializado'}`);
            console.log(`  packs: ${report.packs.join(', ') || 'ninguno'} · archivos verificados: ${report.checkedFiles.length}`);
            for (const issue of report.issues) {
                console.log(`  [${issue.severity.toUpperCase()}] ${issue.code}: ${issue.message}`);
            }
        }
        if (!report.healthy) process.exitCode = 1;
    } else {
        console.error(`Comando desconocido: ${command}`);
        printHelp(pkg.version);
        process.exitCode = 1;
    }
} catch (error) {
    console.error(`Error: ${error.message}`);
    process.exitCode = 1;
}
