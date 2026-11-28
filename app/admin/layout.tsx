// app/admin/layout.tsx
import type { Metadata, Viewport } from 'next';
import React from 'react';
import './admin.css';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export const metadata: Metadata = {
  title: 'tikeai · 管理后台',
  description: 'tikeai 网站运行监控、用户查询与赛事数据管理',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'tikeai Control'
  },
  icons: {
    apple: '/apple-touch-icon.png?v=track-1',
    icon: [
      { url: '/admin-icon-192.png?v=track-1', sizes: '192x192', type: 'image/png' },
      { url: '/admin-icon-512.png?v=track-1', sizes: '512x512', type: 'image/png' },
      { url: '/admin-icon.svg?v=track-1', type: 'image/svg+xml' }
    ]
  }
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#101318'
};

export default function AdminLayout({
  children
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="admin-shell" style={{ minHeight: '100dvh', background: 'var(--bg-primary)', color: 'var(--text-primary)' }}>
      {children}
    </div>
  );
}
