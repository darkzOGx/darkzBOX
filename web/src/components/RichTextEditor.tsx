"use client";

import { useEffect, useRef, useState } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import TextAlign from "@tiptap/extension-text-align";
import { TextStyle } from "@tiptap/extension-text-style";
import { Color } from "@tiptap/extension-color";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Code,
  Indent,
  Italic,
  Link2,
  List,
  ListOrdered,
  Outdent,
  Redo,
  Strikethrough,
  Underline,
  Undo,
  Variable,
  X,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

interface RichTextEditorProps {
  content: string;
  onChange: (html: string) => void;
  placeholder?: string;
  className?: string;
  minHeight?: string;
  showVariables?: boolean;
  variables?: { label: string; value: string }[];
  label?: string;
}

const DEFAULT_VARIABLES = [
  { label: "First name", value: "{firstName}" },
  { label: "Last name", value: "{lastName}" },
  { label: "Company", value: "{companyName}" },
  { label: "Email", value: "{email}" },
];

function Tool({
  icon: Icon,
  title,
  onClick,
  active,
  disabled,
}: {
  icon: LucideIcon;
  title: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={title}
      title={title}
      aria-pressed={active}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "rounded-md p-2 text-zinc-400 hover:bg-white/5 hover:text-white disabled:opacity-30",
        active && "bg-violet-400/15 text-violet-300",
      )}
    >
      <Icon size={15} />
    </button>
  );
}

export function RichTextEditor({
  content,
  onChange,
  placeholder = "Start writing…",
  className,
  minHeight = "150px",
  showVariables = true,
  variables = DEFAULT_VARIABLES,
  label = "Message body",
}: RichTextEditorProps) {
  const [menu, setMenu] = useState<"link" | "variables" | null>(null);
  const [url, setUrl] = useState("");
  const [sourceMode, setSourceMode] = useState(false);
  const source = useRef<HTMLTextAreaElement>(null);

  const editor = useEditor({
    immediatelyRender: false,
    shouldRerenderOnTransaction: true,
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] }, link: { openOnClick: false } }),
      Placeholder.configure({ placeholder }),
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      TextStyle,
      Color,
    ],
    content,
    editorProps: {
      attributes: {
        "aria-label": label,
        role: "textbox",
        "aria-multiline": "true",
        style: "min-height: " + minHeight,
        class: "focus:outline-none",
      },
    },
    onUpdate: ({ editor }) => onChange(editor.getHTML()),
  });

  // Keep the raw source intact through incomplete tags and cursor edits.
  useEffect(() => {
    if (!sourceMode && editor && content !== editor.getHTML()) {
      editor.commands.setContent(content, { emitUpdate: false });
    }
  }, [content, editor, sourceMode]);

  if (!editor) return <div className="rounded-lg bg-black/20" style={{ minHeight }} />;

  function insertVariable(value: string) {
    const input = source.current;
    if (input) {
      const start = input.selectionStart;
      onChange(content.slice(0, start) + value + content.slice(input.selectionEnd));
      requestAnimationFrame(() => {
        input.focus();
        input.setSelectionRange(start + value.length, start + value.length);
      });
    } else {
      editor?.chain().focus().insertContent(value).run();
    }
    setMenu(null);
  }

  function insertLink() {
    if (!editor || !url.trim()) return;
    const href = /^(https?:\/\/|mailto:)/i.test(url.trim()) ? url.trim() : "https://" + url.trim();
    const chain = editor.chain().focus();
    if (editor.state.selection.empty) {
      chain.insertContent({ type: "text", text: href, marks: [{ type: "link", attrs: { href } }] }).run();
    } else {
      chain.setLink({ href }).run();
    }
    setUrl("");
    setMenu(null);
  }

  return (
    <div
      className={cn(
        "min-w-0 rounded-[10px] border border-white/10 bg-black/20 text-sm focus-within:border-violet-400/70",
        className,
      )}
      onKeyDown={(event) => {
        if (menu && event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          setMenu(null);
        }
      }}
    >
      <div className="flex flex-wrap items-center gap-x-1 rounded-t-[9px] border-b border-white/10 bg-white/[.035] p-1.5">
        {!sourceMode && (
          <>
            <div className="flex">
              <Tool
                icon={Bold}
                title="Bold"
                active={editor.isActive("bold")}
                onClick={() => editor.chain().focus().toggleBold().run()}
              />
              <Tool
                icon={Italic}
                title="Italic"
                active={editor.isActive("italic")}
                onClick={() => editor.chain().focus().toggleItalic().run()}
              />
              <Tool
                icon={Underline}
                title="Underline"
                active={editor.isActive("underline")}
                onClick={() => editor.chain().focus().toggleUnderline().run()}
              />
              <Tool
                icon={Strikethrough}
                title="Strikethrough"
                active={editor.isActive("strike")}
                onClick={() => editor.chain().focus().toggleStrike().run()}
              />
            </div>
            <div className="flex">
              <Tool
                icon={List}
                title="Bullet list"
                active={editor.isActive("bulletList")}
                onClick={() => editor.chain().focus().toggleBulletList().run()}
              />
              <Tool
                icon={ListOrdered}
                title="Numbered list"
                active={editor.isActive("orderedList")}
                onClick={() => editor.chain().focus().toggleOrderedList().run()}
              />
              <Tool
                icon={Outdent}
                title="Decrease indent"
                disabled={!editor.can().liftListItem("listItem")}
                onClick={() => editor.chain().focus().liftListItem("listItem").run()}
              />
              <Tool
                icon={Indent}
                title="Increase indent"
                disabled={!editor.can().sinkListItem("listItem")}
                onClick={() => editor.chain().focus().sinkListItem("listItem").run()}
              />
            </div>
            <div className="flex">
              <Tool
                icon={AlignLeft}
                title="Align left"
                active={editor.isActive({ textAlign: "left" })}
                onClick={() => editor.chain().focus().setTextAlign("left").run()}
              />
              <Tool
                icon={AlignCenter}
                title="Center"
                active={editor.isActive({ textAlign: "center" })}
                onClick={() => editor.chain().focus().setTextAlign("center").run()}
              />
              <Tool
                icon={AlignRight}
                title="Align right"
                active={editor.isActive({ textAlign: "right" })}
                onClick={() => editor.chain().focus().setTextAlign("right").run()}
              />
            </div>
            <Tool
              icon={Link2}
              title={editor.isActive("link") ? "Remove link" : "Add link"}
              active={menu === "link" || editor.isActive("link")}
              onClick={() => {
                if (editor.isActive("link")) {
                  editor.chain().focus().extendMarkRange("link").unsetLink().run();
                  setMenu(null);
                } else setMenu(menu === "link" ? null : "link");
              }}
            />
          </>
        )}
        {showVariables && variables.length > 0 && (
          <Tool
            icon={Variable}
            title="Insert variable"
            active={menu === "variables"}
            onClick={() => setMenu(menu === "variables" ? null : "variables")}
          />
        )}
        <div className="ml-auto flex">
          <Tool
            icon={Code}
            title={sourceMode ? "Switch to visual editor" : "Switch to HTML source"}
            active={sourceMode}
            onClick={() => {
              setMenu(null);
              setSourceMode(!sourceMode);
            }}
          />
          {!sourceMode && (
            <>
              <Tool
                icon={Undo}
                title="Undo"
                onClick={() => editor.chain().focus().undo().run()}
                disabled={!editor.can().undo()}
              />
              <Tool
                icon={Redo}
                title="Redo"
                onClick={() => editor.chain().focus().redo().run()}
                disabled={!editor.can().redo()}
              />
            </>
          )}
        </div>
      </div>
      {menu === "link" && (
        <div className="flex items-center gap-2 border-b border-white/10 p-2">
          <input
            aria-label="Link URL"
            autoFocus
            className="field min-w-0 flex-1"
            value={url}
            placeholder="https://example.com"
            onChange={(event) => setUrl(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                insertLink();
              }
            }}
          />
          <button type="button" className="btn" onClick={insertLink} disabled={!url.trim()}>
            Add
          </button>
          <Tool icon={X} title="Close" onClick={() => setMenu(null)} />
        </div>
      )}
      {menu === "variables" && (
        <div className="flex flex-wrap gap-1.5 border-b border-white/10 p-2">
          {variables.map((item) => (
            <button
              key={item.value}
              type="button"
              title={item.value}
              className="rounded-md bg-violet-400/10 px-2.5 py-1.5 text-xs font-medium text-violet-300 hover:bg-violet-400/20"
              onClick={() => insertVariable(item.value)}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
      {sourceMode ? (
        <textarea
          ref={source}
          data-html-source
          aria-label={label + " HTML source"}
          value={content}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          className="block w-full resize-y bg-transparent p-3.5 font-mono text-sm text-emerald-300 focus:outline-none"
          style={{ minHeight }}
        />
      ) : (
        <EditorContent
          editor={editor}
          className="p-3.5 leading-relaxed text-zinc-200 [overflow-wrap:anywhere] [&_a]:text-violet-300 [&_a]:underline [&_ol]:list-decimal [&_ul]:list-disc [&_ol]:pl-6 [&_ul]:pl-6 [&_p.is-editor-empty:first-child]:before:pointer-events-none [&_p.is-editor-empty:first-child]:before:float-left [&_p.is-editor-empty:first-child]:before:h-0 [&_p.is-editor-empty:first-child]:before:text-zinc-500 [&_p.is-editor-empty:first-child]:before:content-[attr(data-placeholder)]"
        />
      )}
    </div>
  );
}
