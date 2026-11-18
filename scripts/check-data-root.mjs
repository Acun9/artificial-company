import { realpathSync } from 'node:fs';
import path from 'node:path';

const [project, data] = process.argv.slice(2);

function isWithin(root, location) {
  const relative = path.relative(root, location);
  return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

// The data directory may not exist on first run. Native realpath resolves
// Windows junctions and short names on the part of the path that does exist.
function existingAncestor(location) {
  try {
    return realpathSync.native(location);
  } catch (error) {
    const parent = path.dirname(location);
    if (error.code !== 'ENOENT' || parent === location) throw error;
    return existingAncestor(parent);
  }
}

if (isWithin(project, data) || isWithin(realpathSync.native(project), existingAncestor(data))) {
  process.exitCode = 2;
}
