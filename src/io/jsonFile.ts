import type { Project } from '../model/types';
import { normalizeProject } from '../store/projectStore';
import { downloadBlob, safeName } from './download';

export function saveProjectJson(p: Project) {
  const blob = new Blob([JSON.stringify(p, null, 2)], { type: 'application/json' });
  downloadBlob(blob, `${safeName(p.name)}.json`);
}

export async function readProjectFile(file: File): Promise<Project> {
  const text = await file.text();
  return normalizeProject(JSON.parse(text));
}
