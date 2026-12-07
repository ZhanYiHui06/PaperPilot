import { forwardRef, memo, useEffect, useImperativeHandle, useRef } from 'react';
import CodeMirror from 'codemirror';
import type { Editor as CodeMirrorEditor } from 'codemirror';
import 'codemirror/lib/codemirror.css';
import 'codemirror/mode/stex/stex';
import 'codemirror/mode/markdown/markdown';

interface LatexCodeMirrorProps {
  value: string;
  onChange: (value: string) => void;
  /** CodeMirror mode. Default: LaTeX. */
  mode?: 'stex' | 'markdown';
  /** Image files pasted or dropped into the editor. When set, they are not
   *  inserted as text; the handler decides what to insert. */
  onImageFiles?: (files: File[]) => void;
  /** Called on Ctrl/Cmd+S. */
  onSave?: () => void;
}

// Imperative handle exposed to parent (toolbar) for inserting LaTeX commands at the cursor.
export interface LatexCodeMirrorHandle {
  insertAtCursor: (text: string) => void;
  focus: () => void;
}

function LatexCodeMirrorComp(props: LatexCodeMirrorProps, ref: React.Ref<LatexCodeMirrorHandle>): React.ReactElement {
  const { value, onChange, mode = 'stex', onImageFiles, onSave } = props;
  const hostRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<CodeMirrorEditor | null>(null);

  // Keep latest onChange without re-running the init effect.
  const onChangeRef = useRef(onChange);
  const onImageFilesRef = useRef(onImageFiles);
  const onSaveRef = useRef(onSave);
  useEffect(() => {
    onChangeRef.current = onChange;
    onImageFilesRef.current = onImageFiles;
    onSaveRef.current = onSave;
  }, [onChange, onImageFiles, onSave]);

  // Expose imperative API to parent
  useImperativeHandle(
    ref,
    (): LatexCodeMirrorHandle => ({
      insertAtCursor: (text: string) => {
        const cm = editorRef.current;
        if (!cm) return;
        const cursor = cm.getCursor();
        cm.replaceRange(text, cursor, undefined, '+input');
        cm.focus();
      },
      focus: () => {
        editorRef.current?.focus();
      },
    }),
    [],
  );

  // Initialize CodeMirror once
  useEffect(() => {
    if (!hostRef.current) return;

    const editor = CodeMirror(hostRef.current, {
      value,
      mode: mode === 'markdown' ? { name: 'markdown', highlightFormatting: true } : 'stex',
      lineNumbers: mode !== 'markdown',
      extraKeys: {
        'Ctrl-S': () => onSaveRef.current?.(),
        'Cmd-S': () => onSaveRef.current?.(),
      },
      lineWrapping: true,
      indentUnit: 2,
      tabSize: 2,
      indentWithTabs: false,
    });

    editorRef.current = editor;

    editor.on('change', () => {
      onChangeRef.current(editor.getValue());
    });

    const takeImages = (files: FileList | null | undefined, event: Event): void => {
      const images = Array.from(files ?? []).filter((f) => f.type.startsWith('image/'));
      if (!images.length || !onImageFilesRef.current) return;
      event.preventDefault();
      onImageFilesRef.current(images);
    };
    editor.on('paste', (_cm: CodeMirrorEditor, e: ClipboardEvent) => takeImages(e.clipboardData?.files, e));
    editor.on('drop', (cm: CodeMirrorEditor, e: DragEvent) => {
      if (!e.dataTransfer?.files.length || !onImageFilesRef.current) return;
      cm.setCursor(cm.coordsChar({ left: e.clientX, top: e.clientY }));
      takeImages(e.dataTransfer.files, e);
    });

    return () => {
      // CodeMirror 5 has no public destroy method; removing the host children
      // detaches its DOM and lets GC reclaim the instance.
      if (hostRef.current) {
        hostRef.current.innerHTML = '';
      }
      editorRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync external value changes into the editor (avoid clobbering when value matches)
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    if (editor.getValue() !== value) {
      editor.setValue(value);
      // CodeMirror 5 needs refresh after setValue when content loads asynchronously,
      // otherwise the editor may render blank until the next interaction.
      requestAnimationFrame(() => editor.refresh());
    }
  }, [value]);

  // Refresh after mount so CodeMirror measures the correct visible size
  useEffect(() => {
    const editor = editorRef.current;
    if (!editor) return;
    const raf = requestAnimationFrame(() => editor.refresh());
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div
      ref={hostRef}
      className={`latex-codemirror-host h-full w-full overflow-hidden${mode === 'markdown' ? ' is-markdown' : ''}`}
    />
  );
}

export const LatexCodeMirror = memo(forwardRef(LatexCodeMirrorComp));
