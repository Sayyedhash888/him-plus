import {
  Box,
  Braces,
  File,
  FileCode2,
  FileCog,
  FileJson,
  FileImage,
  FileKey,
  FileLock2,
  FileText,
  Folder,
  FolderOpen,
  Sparkles,
  Volume2,
  type LucideIcon,
} from 'lucide-react';
import { cn, fileExtension } from '../lib/utils';

/** Official Jupyter mark (simple-icons), coloured with the Jupyter orange. */
function JupyterIcon({
  size,
  className,
}: {
  size: number;
  className?: string;
}) {
  return (
    <svg
      role="img"
      aria-label="Jupyter notebook"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={cn('shrink-0 text-[#f37626]', className)}
      fill="currentColor"
    >
      <path d="M7.157 22.201A1.784 1.799 0 0 1 5.374 24a1.784 1.799 0 0 1-1.784-1.799 1.784 1.799 0 0 1 1.784-1.799 1.784 1.799 0 0 1 1.783 1.799zM20.582 1.427a1.415 1.427 0 0 1-1.415 1.428 1.415 1.427 0 0 1-1.416-1.428A1.415 1.427 0 0 1 19.167 0a1.415 1.427 0 0 1 1.415 1.427zM4.992 3.336A1.047 1.056 0 0 1 3.946 4.39a1.047 1.056 0 0 1-1.047-1.055A1.047 1.056 0 0 1 3.946 2.28a1.047 1.056 0 0 1 1.046 1.056zm7.336 1.517c3.769 0 7.06 1.38 8.768 3.424a9.363 9.363 0 0 0-3.393-4.547 9.238 9.238 0 0 0-5.377-1.728A9.238 9.238 0 0 0 6.95 3.73a9.363 9.363 0 0 0-3.394 4.547c1.713-2.04 5.004-3.424 8.772-3.424zm.001 13.295c-3.768 0-7.06-1.381-8.768-3.425a9.363 9.363 0 0 0 3.394 4.547A9.238 9.238 0 0 0 12.33 21a9.238 9.238 0 0 0 5.377-1.729 9.363 9.363 0 0 0 3.393-4.547c-1.712 2.044-5.003 3.425-8.772 3.425Z" />
    </svg>
  );
}

interface IconSpec {
  icon: LucideIcon;
  className: string;
}

const C_EXTENSIONS = new Set(['c', 'h']);
const CPP_EXTENSIONS = new Set(['cpp', 'cc', 'cxx', 'hpp', 'hh', 'hxx']);
const SHADER_EXTENSIONS = new Set([
  'glsl',
  'vert',
  'frag',
  'geom',
  'comp',
  'tesc',
  'tese',
  'hlsl',
  'fx',
  'wgsl',
  'shader',
]);
const AUDIO_EXTENSIONS = new Set(['wav', 'ogg', 'mp3', 'flac', 'aac', 'm4a']);
const MODEL_3D_EXTENSIONS = new Set(['obj', 'gltf', 'glb', 'fbx', 'dae', 'stl']);

/** Letter badge for languages that have no lucide glyph of their own. */
function LetterIcon({
  label,
  size,
  className,
}: {
  label: string;
  size: number;
  className?: string;
}) {
  const multi = label.length > 1;
  return (
    <svg
      role="img"
      aria-label={`${label} file`}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      className={cn('shrink-0', className)}
      fill="currentColor"
    >
      <text
        x="12"
        y="18"
        textAnchor="middle"
        fontSize={multi ? 14 : 17}
        fontWeight={800}
        fontFamily="ui-sans-serif, system-ui, 'Segoe UI', sans-serif"
        letterSpacing={multi ? -1 : 0}
      >
        {label}
      </text>
    </svg>
  );
}

const byExtension: Record<string, IconSpec> = {
  ts: { icon: FileCode2, className: 'text-azure' },
  tsx: { icon: FileCode2, className: 'text-azure' },
  js: { icon: FileCode2, className: 'text-sand' },
  jsx: { icon: FileCode2, className: 'text-sand' },
  mjs: { icon: FileCode2, className: 'text-sand' },
  cjs: { icon: FileCode2, className: 'text-sand' },
  json: { icon: FileJson, className: 'text-sand' },
  jsonc: { icon: FileJson, className: 'text-sand' },
  css: { icon: Braces, className: 'text-accent' },
  scss: { icon: Braces, className: 'text-accent' },
  less: { icon: Braces, className: 'text-accent' },
  html: { icon: FileCode2, className: 'text-coral-soft' },
  md: { icon: FileText, className: 'text-mist' },
  mdx: { icon: FileText, className: 'text-mist' },
  yml: { icon: FileCog, className: 'text-mint' },
  yaml: { icon: FileCog, className: 'text-mint' },
  toml: { icon: FileCog, className: 'text-mint' },
  sh: { icon: FileCode2, className: 'text-mint' },
  bash: { icon: FileCode2, className: 'text-mint' },
  ps1: { icon: FileCode2, className: 'text-azure' },
  py: { icon: FileCode2, className: 'text-azure' },
  rs: { icon: FileCode2, className: 'text-coral-soft' },
  go: { icon: FileCode2, className: 'text-accent' },
  lua: { icon: FileCode2, className: 'text-azure' },
  gd: { icon: FileCode2, className: 'text-accent' },
  cs: { icon: FileCode2, className: 'text-mint' },
  tscn: { icon: FileCog, className: 'text-accent' },
  tres: { icon: FileCog, className: 'text-sand' },
  godot: { icon: FileCog, className: 'text-accent' },
  cmake: { icon: FileCog, className: 'text-sand' },
  svg: { icon: FileImage, className: 'text-sand' },
  png: { icon: FileImage, className: 'text-sand' },
  jpg: { icon: FileImage, className: 'text-sand' },
  jpeg: { icon: FileImage, className: 'text-sand' },
  webp: { icon: FileImage, className: 'text-sand' },
  ico: { icon: FileImage, className: 'text-sand' },
  env: { icon: FileKey, className: 'text-sand' },
  gitignore: { icon: FileLock2, className: 'text-mist-faint' },
};

export function FileTypeIcon({
  name,
  isDirectory,
  expanded,
  size = 14,
  className,
}: {
  name: string;
  isDirectory?: boolean;
  expanded?: boolean;
  size?: number;
  className?: string;
}) {
  if (isDirectory) {
    const Icon = expanded ? FolderOpen : Folder;
    return (
      <Icon
        size={size}
        className={cn('shrink-0', expanded ? 'text-accent-dim' : 'text-mist-faint', className)}
        strokeWidth={1.75}
      />
    );
  }
  const extension = fileExtension(name);
  if (extension === 'ipynb') {
    return <JupyterIcon size={size} className={className} />;
  }
  if (C_EXTENSIONS.has(extension)) {
    return <LetterIcon label="C" size={size} className={cn('text-azure', className)} />;
  }
  if (CPP_EXTENSIONS.has(extension)) {
    return <LetterIcon label="C++" size={size} className={cn('text-azure', className)} />;
  }
  if (extension === 'pdf') {
    return <LetterIcon label="PDF" size={size} className={cn('text-coral-soft', className)} />;
  }
  if (SHADER_EXTENSIONS.has(extension)) {
    return <Sparkles size={size} className={cn('shrink-0 text-accent', className)} strokeWidth={1.7} />;
  }
  if (AUDIO_EXTENSIONS.has(extension)) {
    return <Volume2 size={size} className={cn('shrink-0 text-mint', className)} strokeWidth={1.7} />;
  }
  if (MODEL_3D_EXTENSIONS.has(extension)) {
    return <Box size={size} className={cn('shrink-0 text-sand', className)} strokeWidth={1.7} />;
  }
  let spec = byExtension[extension];
  if (!spec) {
    if (name.startsWith('.env')) spec = byExtension.env;
    else if (name.toLowerCase() === '.gitignore') spec = byExtension.gitignore;
    else if (name.toLowerCase() === 'cmakelists.txt') spec = byExtension.cmake;
  }
  const Icon = spec?.icon || File;
  return (
    <Icon
      size={size}
      className={cn('shrink-0', spec?.className || 'text-mist-faint', className)}
      strokeWidth={1.7}
    />
  );
}
