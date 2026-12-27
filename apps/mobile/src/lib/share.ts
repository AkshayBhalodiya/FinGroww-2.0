import { Platform, Share } from 'react-native';

/** Downloads in the web preview; opens the system share sheet (save, mail, Drive) on devices. */
export async function shareTextFile(filename: string, content: string, type = 'text/csv'): Promise<void> {
  if (Platform.OS === 'web') {
    const g = globalThis as unknown as {
      document: { createElement(tag: 'a'): { href: string; download: string; click(): void } };
      URL: { createObjectURL(blob: Blob): string; revokeObjectURL(url: string): void };
    };
    const url = g.URL.createObjectURL(new Blob([content], { type } as never));
    const link = g.document.createElement('a');
    link.href = url;
    link.download = filename;
    link.click();
    g.URL.revokeObjectURL(url);
    return;
  }
  await Share.share({ title: filename, message: content });
}
