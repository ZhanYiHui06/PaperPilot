import { memo, useEffect, useMemo, useState } from 'react';
import type { Components } from 'react-markdown';
import { ImageOff } from 'lucide-react';
import { Markdown } from '@renderer/ui';
import { IMAGE_RE, NOTE_RE, mimeOf, resolveFromNote } from './paths';

export function readFileAsBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result);
      resolve(url.slice(url.indexOf(',') + 1));
    };
    reader.onerror = () => reject(reader.error ?? new Error('读取文件失败'));
    reader.readAsDataURL(file);
  });
}

// Image data URLs per project, shared across renders so typing does not
// re-read every image from disk.
const imageCache = new Map<string, Promise<string | null>>();

function loadImage(projectId: string, path: string): Promise<string | null> {
  const key = `${projectId}:${path}`;
  let hit = imageCache.get(key);
  if (!hit) {
    hit = window.api.notes
      .readBinary(projectId, path)
      .then((b64) => `data:${mimeOf(path)};base64,${b64}`)
      .catch(() => {
        imageCache.delete(key);
        return null;
      });
    imageCache.set(key, hit);
  }
  return hit;
}

function NoteImage({ projectId, path, alt }: { projectId: string; path: string; alt: string }): React.ReactElement {
  const [src, setSrc] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    void loadImage(projectId, path).then((s) => alive && setSrc(s));
    return () => {
      alive = false;
    };
  }, [projectId, path]);
  if (src === null)
    return (
      <span className="inline-flex items-center gap-1.5 rounded-xs bg-tint px-2 py-1 text-caption text-fg-subtle">
        <ImageOff className="size-3.5" />
        找不到图片 {path}
      </span>
    );
  return <img src={src ?? undefined} alt={alt} className="max-w-full rounded-xs" />;
}

interface NotePreviewProps {
  projectId: string;
  notePath: string;
  content: string;
  onOpenNote: (path: string) => void;
}

// Rendered note. Relative image paths are read from the notes folder;
// links to other notes open them in place, web links open in the browser.
function NotePreviewComp({ projectId, notePath, content, onOpenNote }: NotePreviewProps): React.ReactElement {
  const components = useMemo<Components>(
    () => ({
      img: ({ src, alt }) => {
        const target = typeof src === 'string' ? resolveFromNote(notePath, src) : null;
        if (target && IMAGE_RE.test(target)) return <NoteImage projectId={projectId} path={target} alt={alt ?? ''} />;
        return (
          <img src={typeof src === 'string' ? src : undefined} alt={alt ?? ''} className="max-w-full rounded-xs" />
        );
      },
      a: ({ href, children }) => {
        const target = href ? resolveFromNote(notePath, href) : null;
        if (target && NOTE_RE.test(target))
          return (
            <a
              href="#"
              onClick={(e) => {
                e.preventDefault();
                onOpenNote(target);
              }}
            >
              {children}
            </a>
          );
        if (href?.startsWith('#')) return <a href={href}>{children}</a>;
        return (
          <a href={href} target="_blank" rel="noreferrer">
            {children}
          </a>
        );
      },
    }),
    [projectId, notePath, onOpenNote],
  );

  if (!content.trim()) return <p className="px-6 py-5 text-body text-fg-subtle">这篇笔记还是空的。</p>;
  return (
    <Markdown className="px-6 py-5" components={components}>
      {content}
    </Markdown>
  );
}

export const NotePreview = memo(NotePreviewComp);
