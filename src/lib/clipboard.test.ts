import { afterEach, describe, expect, it, vi } from 'vitest';
import { copyText } from './clipboard';

function setClipboard(value: unknown): void {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value,
  });
}

function setExecCommand(impl: ((command: string) => boolean) | undefined): void {
  Object.defineProperty(document, 'execCommand', {
    configurable: true,
    writable: true,
    value: impl,
  });
}

describe('copyText', () => {
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'clipboard');
    Reflect.deleteProperty(document, 'execCommand');
  });

  it('uses the async Clipboard API when available', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>().mockResolvedValue(undefined);
    setClipboard({ writeText });
    await expect(copyText('hello')).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith('hello');
  });

  it('falls back to a hidden textarea when the Clipboard API rejects', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>().mockRejectedValue(new Error('denied'));
    setClipboard({ writeText });
    const execCommand = vi.fn<(command: string) => boolean>().mockReturnValue(true);
    setExecCommand(execCommand);

    await expect(copyText('fallback text')).resolves.toBe(true);
    expect(execCommand).toHaveBeenCalledWith('copy');
    expect(document.querySelector('textarea')).toBeNull();
  });

  it('returns false when the fallback copy command reports failure', async () => {
    setClipboard({ writeText: vi.fn<() => Promise<void>>().mockRejectedValue(new Error('denied')) });
    setExecCommand(() => false);
    await expect(copyText('nope')).resolves.toBe(false);
  });

  it('returns false when both clipboard paths throw', async () => {
    setClipboard({ writeText: vi.fn<() => Promise<void>>().mockRejectedValue(new Error('denied')) });
    setExecCommand(() => {
      throw new Error('unsupported');
    });
    await expect(copyText('nope')).resolves.toBe(false);
  });

  it('uses the fallback when navigator has no clipboard object', async () => {
    Reflect.deleteProperty(navigator, 'clipboard');
    const execCommand = vi.fn<(command: string) => boolean>().mockReturnValue(true);
    setExecCommand(execCommand);
    await expect(copyText('legacy')).resolves.toBe(true);
    expect(execCommand).toHaveBeenCalledWith('copy');
  });
});
