/**
 * Ids of events appended by repeatable rules (`once: false`): each firing k gets `<template id>.n<k>`,
 * so a second firing never collides with the first. `eventOccurred: "<template id>"` matches them all.
 */

export function repeatInstanceId(templateId: string, firing: number): string {
  return `${templateId}.n${firing}`;
}

/** True if `id` is `<templateId>.n<k>` for some k ≥ 1. */
export function isRepeatInstanceOf(id: string, templateId: string): boolean {
  const prefix = `${templateId}.n`;
  if (!id.startsWith(prefix)) return false;
  const k = id.slice(prefix.length);
  return /^[1-9][0-9]*$/.test(k);
}

/**
 * True if `id` is an instance of `templateId`: `<templateId>.n<k>` (a repeatable rule's firing) or
 * `<templateId>.s<k>` (an event series' occurrence), k ≥ 1.
 */
export function isInstanceOf(id: string, templateId: string): boolean {
  if (!id.startsWith(`${templateId}.`)) return false;
  return /^[ns][1-9][0-9]*$/.test(id.slice(templateId.length + 1));
}
