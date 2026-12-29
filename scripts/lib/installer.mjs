import {lstat, mkdir, readdir, readFile, rm, rmdir, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {renderAdapterFile, renderAgentsIndex, renderAgentsMarkdown} from './context-generator.mjs';
import {detectRepository} from './detector.mjs';
import {
    appendBlock, blockDigest, findBlock, isIntact, matchesDigest, replaceBlock, sha256, stripBlock, toBytes, toText, wrapBlock
} from './managed-block.mjs';
import {PROJECT_PROFILES, resolvePackFiles, SKILL_FOLDERS} from './packs.mjs';

const LOCK_RELATIVE = '.kronforge/lock.json';
const HISTORY_DIR_RELATIVE = '.kronforge/history';

// Borra las carpetas que quedan vacías, sin pasar de la raíz.
async function pruneEmpty(root, start) {
    for (let folder = start; folder !== root; folder = path.dirname(folder)) {
        try {
            await rmdir(folder);
        } catch {
            break;
        }
    }
}

async function removeManaged(root, resolved) {
    await rm(resolved, {force: true});
    await pruneEmpty(root, path.dirname(resolved));
}

function stableJson(value) {
    return Buffer.from(`${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function assertSafeRelativeTarget(root, relativeTarget) {
    if (typeof relativeTarget !== 'string' || !relativeTarget || path.isAbsolute(relativeTarget)) {
        throw new Error(`Ruta de destino no permitida: ${relativeTarget}`);
    }
    const normalized = relativeTarget.replace(/\\/g, '/');
    if (normalized.split('/').some((part) => part === '..' || part === '')) {
        throw new Error(`Ruta de destino insegura: ${relativeTarget}`);
    }
    const resolved = path.resolve(root, normalized);
    const prefix = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
    if (!resolved.startsWith(prefix)) {
        throw new Error(`Escape fuera de la raíz del repositorio: ${relativeTarget}`);
    }
    return {normalized, resolved};
}

async function statSafe(target) {
    try {
        return await lstat(target);
    } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
    }
}

export async function readLock(root) {
    const lockPath = path.join(root, LOCK_RELATIVE);
    const stat = await statSafe(lockPath);
    if (!stat) return null;
    if (stat.isSymbolicLink() || !stat.isFile()) {
        throw new Error(`Lock inválido en ${LOCK_RELATIVE}`);
    }
    return JSON.parse(await readFile(lockPath, 'utf8'));
}

async function buildDesiredFiles(root, detection, {profileId, packIds, adapters = [], skillFolders, generateContext = false}) {
    const resolved = await resolvePackFiles(packIds, {skillFolders});
    const desired = new Map();

    for (const file of resolved.files) {
        desired.set(file.target, {
            target: file.target,
            packId: file.packId,
            sourceRef: file.sourceRef,
            skillFolder: file.skillFolder,
            bytes: file.bytes,
            sha256: sha256(file.bytes)
        });
    }

    if (generateContext) {
        desired.set('AGENTS.md', {
            target: 'AGENTS.md',
            packId: 'context',
            sourceRef: 'generated:agents-md',
            own: wrapBlock(renderAgentsMarkdown(detection, profileId || 'custom', resolved)),
            guest: wrapBlock(renderAgentsIndex(resolved))
        });
    }

    for (const adapterId of adapters) {
        const rendered = renderAdapterFile(adapterId, detection.name);
        if (!rendered) continue;
        const {target, bytes, linked} = rendered;
        const file = {target, packId: `adapter:${adapterId}`, sourceRef: `generated:adapter:${adapterId}`};
        const block = linked && wrapBlock(bytes.toString('utf8'));
        desired.set(target, block ? {...file, own: block, guest: block, linked} : {...file, bytes, sha256: sha256(bytes)});
    }

    return {
        frameworkVersion: resolved.frameworkVersion,
        packs: resolved.packs,
        files: [...desired.values()].sort((a, b) => a.target.localeCompare(b.target))
    };
}

// Un bloque dentro de un archivo que puede ser del equipo. `own`: el archivo lo creó KronForge. `guest`: ya existía.
// Devuelve null si el archivo del equipo ya hace lo que haría el bloque.
async function planBlock(root, file, prior, force) {
    const {normalized: target, resolved} = assertSafeRelativeTarget(root, file.target);
    const {packId, sourceRef} = file;
    const write = (action, block, text, origin) => ({
        op: {action, target, packId, sha256: blockDigest(block)},
        bytes: toBytes(text),
        entry: {target, packId, sourceRef, sha256: blockDigest(block), block: true, ...origin}
    });
    const conflict = (reason) => ({op: {action: 'conflict', target, packId, reason}, entry: prior});

    const stat = await statSafe(resolved);
    if (!stat) return write('create', file.own, `${file.own}\n`, {created: true});
    if (!stat.isFile()) return conflict('not-a-regular-file');
    const bytes = await readFile(resolved);
    const text = toText(bytes);
    if (text.includes('\0')) return conflict('not-text');
    const found = findBlock(text);
    if (found?.broken) return conflict('broken-block');

    if (found) {
        const origin = prior?.block ? {created: prior.created, joint: prior.joint} : {created: !found.outside.trim()};
        const block = origin.created ? file.own : file.guest;
        const digest = blockDigest(found.block);
        if (digest === blockDigest(block)) return write('unchanged', block, text, origin);
        if (digest === prior?.sha256 || force) return write('update', block, replaceBlock(text, block), origin);
        return conflict(prior ? 'modified-locally' : 'unmanaged-existing-file');
    }
    // Hasta la 3.5.0 KronForge era dueño del archivo entero. Si nadie lo tocó, pasa a ser un bloque.
    if (prior && !prior.block && matchesDigest(bytes, prior.sha256)) return write('update', file.own, `${file.own}\n`, {created: true});
    if (file.linked?.test(text)) return null;
    if (prior?.block && !force) return conflict('block-removed');
    const {joint, text: next} = appendBlock(text, file.guest);
    return write('update', file.guest, next, {created: false, joint});
}

// Un archivo que KronForge entrega entero: guías, skills y la regla de Cursor.
async function planWhole(root, file, prior, force) {
    const {normalized: target, resolved} = assertSafeRelativeTarget(root, file.target);
    const {packId, sourceRef, sha256: digest, bytes} = file;
    const entry = {target, packId, sourceRef, sha256: digest};
    const stat = await statSafe(resolved);
    if (stat?.isSymbolicLink()) {
        throw new Error(`Enlace simbólico no permitido en destino: ${target}`);
    }
    if (!stat) return {op: {action: 'create', target, packId, sha256: digest}, bytes, entry};
    const current = await readFile(resolved);
    if (matchesDigest(current, digest)) {
        // Si el equipo ya tenía el mismo archivo, sigue siendo suyo: uninstall no debe borrarlo.
        const ours = prior || target.startsWith('.kronforge/');
        return {op: {action: 'unchanged', target, packId, sha256: digest}, entry: ours ? entry : null};
    }
    const before = sha256(current);
    if (prior && matchesDigest(current, prior.sha256)) return {op: {action: 'update', target, packId, before, sha256: digest}, bytes, entry};
    if (force) return {op: {action: 'overwrite', target, packId, before, sha256: digest}, bytes, entry};
    return {op: {action: 'conflict', target, packId, reason: prior ? 'modified-locally' : 'unmanaged-existing-file'}, entry: prior};
}

const planFile = (root, file, prior, force) => (file.own ? planBlock : planWhole)(root, file, prior, force);

// Retira lo que puso KronForge: el archivo si era suyo, o solo su bloque si el resto es del equipo.
async function planRemoval(root, entry, force) {
    const {normalized: target, resolved} = assertSafeRelativeTarget(root, entry.target);
    const {packId} = entry;
    const missing = {op: {action: 'already-missing', target, packId}};
    const preserve = {op: {action: 'preserve', target, packId, reason: 'modified-locally'}, entry};
    const stat = await statSafe(resolved);
    if (!stat) return missing;
    if (!stat.isFile()) return preserve;
    const current = await readFile(resolved);
    const remove = {op: {action: 'remove', target, packId, sha256: sha256(current)}};
    if (!entry.block) return force || isIntact(current, entry) ? remove : preserve;

    const text = toText(current);
    const found = findBlock(text);
    if (!found) return missing;
    if (found.broken || (!force && !isIntact(current, entry))) return preserve;
    const rest = stripBlock(text, entry.joint);
    if (entry.created && !rest.trim()) return remove;
    return {op: {action: 'restore', target, packId, sha256: sha256(toBytes(rest))}, bytes: toBytes(rest)};
}

export async function planInstall(targetDir, options = {}) {
    const root = path.resolve(targetDir || process.cwd());
    const detection = await detectRepository(root);
    const existingLock = await readLock(root);

    let profileId = options.profile || existingLock?.profile || null;
    let packIds = Array.isArray(options.packs) ? [...options.packs] : [];
    let adapters = Array.isArray(options.adapters) ? [...options.adapters] : [];

    if (options.init) {
        profileId = options.profile || detection.recommendations.profile;
        const profile = PROJECT_PROFILES[profileId];
        if (!profile) {
            throw new Error(`Perfil desconocido: ${profileId}. Disponibles: ${Object.keys(PROJECT_PROFILES).join(', ')}`);
        }
        packIds = [...new Set([...(existingLock?.packs || []).map((p) => p.id), ...profile.packs, ...packIds])];
        if (!options.adapters) {
            adapters = [...new Set([...(existingLock?.adapters || []), ...profile.defaultAdapters])];
        }
    } else {
        packIds = [...new Set([...(existingLock?.packs || []).map((p) => p.id), ...packIds])];
        adapters = [...new Set([...(existingLock?.adapters || []), ...adapters])];
    }

    // Claude Code solo recibe AGENTS.md si un CLAUDE.md lo importa. También para instalaciones anteriores.
    if (packIds.length && !options.adapters && !existingLock?.skillFolders) adapters = [...new Set([...adapters, 'claude'])];

    // Sin una lista explícita de clientes se instala para todos. Si la hay, .claude/skills solo se usa con Claude Code.
    let skillFolders = existingLock?.skillFolders || SKILL_FOLDERS;
    if (options.init && options.adapters) {
        const usesClaude = adapters.includes('claude') || detection.agentFiles.includes('CLAUDE.md') || Boolean(await statSafe(path.join(root, '.claude')));
        skillFolders = SKILL_FOLDERS.filter((folder) => usesClaude || !folder.startsWith('.claude/'));
    } else if (adapters.includes('claude')) {
        skillFolders = SKILL_FOLDERS;
    }

    const desired = await buildDesiredFiles(root, detection, {
        profileId,
        packIds,
        adapters,
        skillFolders,
        generateContext: Boolean(packIds.length || existingLock?.files?.some((f) => f.packId === 'context'))
    });

    const managedMap = new Map((existingLock?.files || []).map((f) => [f.target, f]));
    const operations = [];
    const conflicts = [];
    const preserved = [];

    // Un skill del equipo con el mismo nombre se respeta entero: no se mezcla con el de KronForge ni bloquea lo demás.
    const teamSkills = new Set();
    for (const file of desired.files) {
        if (!file.skillFolder || options.force || managedMap.has(file.target)) continue;
        const {resolved} = assertSafeRelativeTarget(root, file.target);
        const stat = await statSafe(resolved);
        if (stat?.isFile() && !matchesDigest(await readFile(resolved), file.sha256)) teamSkills.add(file.skillFolder);
    }
    for (const target of teamSkills) preserved.push({target, reason: 'team-skill'});
    desired.files = desired.files.filter((file) => !teamSkills.has(file.skillFolder));

    const writes = new Map();
    const files = [];
    for (const file of desired.files) {
        const planned = await planFile(root, file, managedMap.get(file.target), options.force);
        if (!planned) continue;
        const {op, bytes, entry} = planned;
        operations.push(op);
        if (op.action === 'conflict') conflicts.push({target: op.target, reason: op.reason});
        else if (bytes && op.action !== 'unchanged') writes.set(op.target, bytes);
        if (entry) files.push(entry);
    }

    // Lo que se instaló antes y ya no se entrega en esa ruta se retira, salvo que el equipo lo haya cambiado.
    const desiredTargets = new Set(operations.map((op) => op.target));
    for (const entry of managedMap.values()) {
        if (desiredTargets.has(entry.target)) continue;
        const {op, bytes} = await planRemoval(root, entry, false);
        if (op.action === 'preserve') preserved.push({target: op.target, reason: op.reason});
        else if (op.action !== 'already-missing') operations.push(op);
        if (bytes) writes.set(op.target, bytes);
    }

    const plan = {
        schemaVersion: 1,
        operation: options.init ? 'init' : options.update ? 'update' : 'install',
        root,
        profile: profileId,
        frameworkVersion: desired.frameworkVersion,
        packs: desired.packs,
        adapters,
        skillFolders,
        operations,
        conflicts,
        preserved,
        summary: {
            create: operations.filter((op) => op.action === 'create').length,
            update: operations.filter((op) => ['update', 'overwrite', 'restore'].includes(op.action)).length,
            remove: operations.filter((op) => op.action === 'remove').length,
            unchanged: operations.filter((op) => op.action === 'unchanged').length,
            conflict: conflicts.length
        }
    };

    return {
        plan,
        planSha256: sha256(stableJson(plan)),
        existingLock,
        writes,
        files
    };
}

// Guarda el estado previo de cada archivo que se va a tocar. Sin instalación anterior, el lock guardado es null.
async function saveSnapshot(root, existingLock, touchedTargets) {
    const snapshotId = `${Date.now()}-${sha256(stableJson(existingLock)).slice(0, 8)}`;
    const snapshotDir = path.join(root, HISTORY_DIR_RELATIVE, snapshotId);
    await mkdir(path.join(snapshotDir, 'files'), {recursive: true});
    await writeFile(path.join(snapshotDir, 'lock.json'), stableJson(existingLock));

    const backedUp = [];
    const created = [];
    for (const target of touchedTargets) {
        const {normalized, resolved} = assertSafeRelativeTarget(root, target);
        const stat = await statSafe(resolved);
        if (stat?.isFile()) {
            const dest = path.join(snapshotDir, 'files', normalized);
            await mkdir(path.dirname(dest), {recursive: true});
            await writeFile(dest, await readFile(resolved));
            backedUp.push(normalized);
        } else {
            created.push(normalized);
        }
    }
    await writeFile(path.join(snapshotDir, 'meta.json'), stableJson({snapshotId, backedUp, created}));
    return snapshotId;
}

async function applyChanges(root, existingLock, operations, writes) {
    const removals = operations.filter((op) => op.action === 'remove').map((op) => op.target);
    const touched = [...writes.keys(), ...removals];
    const snapshotId = touched.length ? await saveSnapshot(root, existingLock, touched) : null;
    for (const [target, bytes] of writes) {
        const {resolved} = assertSafeRelativeTarget(root, target);
        await mkdir(path.dirname(resolved), {recursive: true});
        await writeFile(resolved, bytes);
    }
    for (const target of removals) await removeManaged(root, assertSafeRelativeTarget(root, target).resolved);
    return snapshotId;
}

export async function writeLock(root, lock) {
    const lockPath = path.join(root, LOCK_RELATIVE);
    if (!lock) return removeManaged(root, lockPath);
    await mkdir(path.dirname(lockPath), {recursive: true});
    await writeFile(lockPath, stableJson(lock));
}

export async function applyInstall(targetDir, options = {}) {
    const {plan, planSha256, existingLock, writes, files} = await planInstall(targetDir, options);
    if (options.dryRun) {
        return {applied: false, dryRun: true, plan, planSha256};
    }

    // Un conflicto no detiene lo demás: ese archivo se queda como lo dejó el equipo.
    const snapshotId = await applyChanges(plan.root, existingLock, plan.operations, writes);
    const nextLock = {
        schemaVersion: 1,
        frameworkVersion: plan.frameworkVersion,
        profile: plan.profile,
        packs: plan.packs,
        adapters: plan.adapters,
        skillFolders: plan.skillFolders,
        files,
        ...(existingLock?.commandRuns && {commandRuns: existingLock.commandRuns})
    };
    await writeLock(plan.root, nextLock);

    return {applied: true, dryRun: false, snapshotId, plan, planSha256, lock: nextLock};
}

export async function planUninstall(targetDir, packIds, options = {}) {
    const root = path.resolve(targetDir || process.cwd());
    const existingLock = await readLock(root);
    if (!existingLock) {
        throw new Error('No existe instalación de KronForge en este directorio (.kronforge/lock.json ausente).');
    }
    const targetSet = new Set(packIds);
    const packs = (existingLock.packs || []).filter((pack) => !targetSet.has(pack.id));
    const operations = [];
    const preserved = [];
    const writes = new Map();
    const files = [];

    // Mientras quede algún pack, el índice se regenera sin los retirados. Si no queda ninguno, se va todo.
    const context = new Map();
    if (packs.length) {
        const desired = await buildDesiredFiles(root, await detectRepository(root), {
            profileId: existingLock.profile,
            packIds: packs.map((pack) => pack.id),
            adapters: existingLock.adapters,
            skillFolders: existingLock.skillFolders,
            generateContext: true
        });
        for (const file of desired.files) if (file.own) context.set(file.target, file);
    }

    for (const entry of existingLock.files || []) {
        const isContext = entry.packId === 'context' || entry.packId.startsWith('adapter:');
        let planned;
        if (isContext && packs.length) {
            const file = context.get(entry.target);
            planned = file && await planFile(root, file, entry, options.force);
        } else if (isContext || targetSet.has(entry.packId)) {
            planned = await planRemoval(root, entry, options.force);
        }
        if (!planned) {
            files.push(entry);
            continue;
        }
        const {op, bytes} = planned;
        operations.push(op);
        if (['preserve', 'conflict'].includes(op.action)) preserved.push({target: op.target, packId: op.packId, reason: op.reason});
        else if (bytes && op.action !== 'unchanged') writes.set(op.target, bytes);
        if (planned.entry) files.push(planned.entry);
    }

    const plan = {
        schemaVersion: 1,
        operation: 'uninstall',
        root,
        removedPacks: [...targetSet],
        operations,
        preserved
    };

    // Si no queda nada instalado, tampoco queda el lock.
    const nextLock = packs.length || files.length
        ? {...existingLock, packs, adapters: packs.length ? existingLock.adapters : [], files}
        : null;
    return {plan, planSha256: sha256(stableJson(plan)), existingLock, writes, nextLock};
}

export async function applyUninstall(targetDir, packIds, options = {}) {
    const {plan, planSha256, existingLock, writes, nextLock} = await planUninstall(targetDir, packIds, options);
    if (options.dryRun) {
        return {applied: false, dryRun: true, plan, planSha256};
    }
    const snapshotId = await applyChanges(plan.root, existingLock, plan.operations, writes);
    await writeLock(plan.root, nextLock);
    return {applied: true, dryRun: false, snapshotId, plan, planSha256, lock: nextLock};
}

// Decide cómo devolver un archivo a su estado previo sin perder lo que el equipo escribió después.
// `now` y `before` son bytes, o null si el archivo no existe o no existía. Devuelve {bytes}, donde null es borrar, o null si no se puede.
function revertFile(now, before, entry, previousEntry) {
    if (!now || (before && now.equals(before))) return {bytes: before};
    const text = toText(now);
    const beforeText = before && toText(before);
    const previousBlock = beforeText && findBlock(beforeText);

    if (!entry) {
        // Un uninstall había quitado el bloque.
        if (!previousBlock || previousBlock.broken || findBlock(text)) return null;
        const untouched = stripBlock(beforeText, previousEntry?.joint) === text;
        return {bytes: untouched ? before : toBytes(appendBlock(text, previousBlock.block).text)};
    }
    if (!isIntact(now, entry)) return null;
    if (!entry.block) return {bytes: before};
    if (previousBlock) return previousBlock.broken ? null : {bytes: toBytes(replaceBlock(text, previousBlock.block))};
    if (before && previousEntry && entry.created) {
        // Antes el archivo entero era de KronForge y el bloque lo reemplazó.
        return {bytes: findBlock(text).outside.trim() ? toBytes(replaceBlock(text, beforeText.replace(/\r\n/g, '\n').trimEnd())) : before};
    }
    const rest = stripBlock(text, entry.joint);
    return {bytes: entry.created && !rest.trim() ? null : toBytes(rest)};
}

export async function rollbackInstall(targetDir, options = {}) {
    const root = path.resolve(targetDir || process.cwd());
    const historyDir = path.join(root, HISTORY_DIR_RELATIVE);
    const snapshots = (await readdir(historyDir).catch(() => [])).sort();
    if (!snapshots.length) {
        throw new Error('No hay snapshots disponibles en .kronforge/history para ejecutar rollback.');
    }

    const latestId = snapshots.at(-1);
    const snapshotDir = path.join(historyDir, latestId);
    const previousLock = JSON.parse(await readFile(path.join(snapshotDir, 'lock.json'), 'utf8'));
    const currentLock = await readLock(root);

    if (options.dryRun) {
        return {
            rolledBack: false,
            dryRun: true,
            snapshotId: latestId,
            targetPacks: (previousLock?.packs || []).map((p) => p.id)
        };
    }

    const meta = JSON.parse(await readFile(path.join(snapshotDir, 'meta.json'), 'utf8'));
    const entries = new Map((currentLock?.files || []).map((file) => [file.target, file]));
    const previousEntries = new Map((previousLock?.files || []).map((file) => [file.target, file]));
    // Los snapshots de la 3.5.0 no anotan lo creado: se deduce de los dos locks.
    const created = meta.created || [...entries.keys()].filter((target) => !previousEntries.has(target));
    const preserved = [];
    for (const target of new Set([...created, ...(meta.backedUp || [])])) {
        const {resolved} = assertSafeRelativeTarget(root, target);
        const stat = await statSafe(resolved);
        const backupFile = path.join(snapshotDir, 'files', target);
        const before = await statSafe(backupFile) ? await readFile(backupFile) : null;
        const reverted = stat && !stat.isFile()
            ? null
            : revertFile(stat && await readFile(resolved), before, entries.get(target), previousEntries.get(target));
        if (!reverted) {
            preserved.push({target, reason: 'modified-locally'});
        } else if (reverted.bytes) {
            await mkdir(path.dirname(resolved), {recursive: true});
            await writeFile(resolved, reverted.bytes);
        } else if (stat) {
            await removeManaged(root, resolved);
        }
    }

    await writeLock(root, previousLock);
    await rm(snapshotDir, {recursive: true, force: true});
    await pruneEmpty(root, historyDir);

    return {
        rolledBack: true,
        dryRun: false,
        snapshotId: latestId,
        preserved,
        lock: previousLock
    };
}

export async function runDoctor(targetDir) {
    const root = path.resolve(targetDir || process.cwd());
    const detection = await detectRepository(root);
    const lock = await readLock(root);
    const issues = [];
    const checkedFiles = [];

    if (!lock) {
        issues.push({
            severity: 'info',
            code: 'NOT_INITIALIZED',
            message: 'KronForge no está inicializado en este directorio. Ejecuta `npx kronforge init --dry-run`.'
        });
    } else {
        for (const file of lock.files || []) {
            const {normalized, resolved} = assertSafeRelativeTarget(root, file.target);
            const stat = await statSafe(resolved);
            if (!stat) {
                issues.push({severity: 'error', code: 'MISSING_FILE', target: normalized, message: `Archivo gestionado ausente: ${normalized}`});
                checkedFiles.push({target: normalized, status: 'missing'});
                continue;
            }
            if (stat.isSymbolicLink()) {
                issues.push({severity: 'error', code: 'SYMLINK_TARGET', target: normalized, message: `Destino reemplazado por enlace simbólico: ${normalized}`});
                checkedFiles.push({target: normalized, status: 'symlink'});
                continue;
            }
            if (!isIntact(await readFile(resolved), file)) {
                issues.push({severity: 'warn', code: 'LOCAL_DRIFT', target: normalized, message: `Archivo gestionado modificado localmente: ${normalized}`});
                checkedFiles.push({target: normalized, status: 'drifted'});
            } else {
                checkedFiles.push({target: normalized, status: 'ok'});
            }
        }
    }

    if (lock?.files?.some((file) => /^\.kronforge\/packs\/.*\.SKILL\.md$/.test(file.target))) {
        issues.push({severity: 'warn', code: 'LEGACY_SKILL_PATH', message: 'Hay skills en una carpeta que los clientes no revisan. Ejecuta `npx kronforge update` para moverlos.'});
    }

    if (!detection.agentFiles.includes('AGENTS.md')) {
        issues.push({severity: 'warn', code: 'NO_AGENTS_MD', message: 'No se encontró AGENTS.md en la raíz del repositorio.'});
    }

    return {
        root,
        healthy: !issues.some((i) => i.severity === 'error'),
        initialized: Boolean(lock),
        profile: lock?.profile || null,
        packs: (lock?.packs || []).map((p) => p.id),
        checkedFiles,
        issues,
        detection
    };
}

export async function repairInstall(targetDir, options = {}) {
    const root = path.resolve(targetDir || process.cwd());
    const doctor = await runDoctor(root);
    if (!doctor.initialized) {
        throw new Error('No existe instalación de KronForge en este directorio (.kronforge/lock.json ausente).');
    }

    const missing = doctor.checkedFiles.filter((f) => f.status === 'missing').map((f) => f.target);
    const drifted = doctor.checkedFiles.filter((f) => f.status === 'drifted').map((f) => f.target);

    if (!missing.length && (!drifted.length || !options.force)) {
        return {
            repaired: false,
            dryRun: Boolean(options.dryRun),
            missing,
            drifted,
            message: drifted.length
                ? 'Archivos modificados localmente preservados. Usa --force solo si deseas restaurarlos al estado del lock.'
                : 'La instalación ya está saludable; no se requiere reparación.'
        };
    }

    const result = await applyInstall(root, {
        update: true,
        dryRun: Boolean(options.dryRun),
        force: Boolean(options.force)
    });

    return {
        repaired: Boolean(result.applied),
        dryRun: Boolean(options.dryRun),
        missing,
        drifted,
        snapshotId: result.snapshotId || null,
        plan: result.plan
    };
}
