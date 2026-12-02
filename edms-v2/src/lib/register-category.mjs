export const policyMenus = ['Ketetapan', 'Peraturan'];
export const policySections = ['Lembaga', 'Internal'];
export function isPolicySection(category) {
  return policyMenus.some(menu => policySections.some(section => category === menu + '/' + section));
}

export function policyUploadLocation(scope) {
  if (!isPolicySection(scope)) return null;
  const [category, relativePath] = scope.split('/');
  return {category,relativePath};
}

export function attachmentLabel(value,index) {
  const prefix = /^lampiran\b\s*(?:no\.?\s*)?(\d+)?\s*[.\-–—:)]*\s*/i;
  let title = value.trim(), number;
  for (let match; (match=prefix.exec(title));) {
    if (match[1]) number ??= String(Number(match[1]));
    title = title.slice(match[0].length);
  }
  return {number:number || String(index+1),title};
}

/** @template {{id:string,parentId: string|null, name: string}} T
 * @param {T[]} folders
 * @param {string} category
 */
export function categoryRoots(folders, category) {
  const roots = folders.filter(folder => !folder.parentId);
  if (isPolicySection(category)) {
    const [menu, section] = category.toLocaleLowerCase('id').split('/');
    const parent = roots.find(folder => folder.name.trim().toLocaleLowerCase('id') === menu);
    const explicit = parent && folders.find(folder => folder.parentId === parent.id && folder.name.trim().toLocaleLowerCase('id') === section);
    return { explicit, legacy: [] };
  }
  const explicit = roots.find(folder => folder.name.trim().localeCompare(category, 'id', { sensitivity: 'base' }) === 0);
  const legacy = category === 'Sertifikasi'
    ? roots.filter(folder => /^\d+\s*\.\s*(MM|BMK|BMA|BST)\s*-/i.test(folder.name.trim()))
    : [];
  return { explicit, legacy };
}
