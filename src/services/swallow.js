const fs = require('fs');
const path = require('path');
const { shell } = require('electron');

const MAX_FILES = 10;

async function swallowOne(target) {
  const filePath = typeof target === 'string' ? target : '';
  if (!filePath || !path.isAbsolute(filePath)) {
    return { path: filePath, ok: false, reason: 'Not a valid file path.' };
  }

  let stat;
  try {
    stat = fs.lstatSync(filePath);
  } catch (e) {
    return { path: filePath, ok: false, reason: 'File not found.' };
  }

  if (stat.isDirectory()) {
    return { path: filePath, ok: false, reason: 'Folders are too big to swallow.' };
  }

  try {
    // Electron moves the file to the operating system's recoverable trash.
    await shell.trashItem(filePath);
    if (fs.existsSync(filePath)) {
      return { path: filePath, ok: false, reason: 'Could not move it to the Trash or Recycle Bin.' };
    }
    return { path: filePath, ok: true, name: path.basename(filePath), size: stat.size };
  } catch (e) {
    return { path: filePath, ok: false, reason: e.message };
  }
}

async function swallow(targets) {
  const list = Array.isArray(targets) ? targets : [];
  const results = [];
  for (const target of list.slice(0, MAX_FILES)) {
    results.push(await swallowOne(target));
  }
  return {
    swallowed: results.filter((r) => r.ok),
    refused: results.filter((r) => !r.ok),
    truncated: list.length > MAX_FILES,
  };
}

module.exports = { swallow, MAX_FILES };
