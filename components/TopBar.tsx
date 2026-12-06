import type { ReactNode } from 'react'

export function TopBar({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <header className="top-bar">
      <div className="top-bar-title">
        <h1>{title}</h1>
        {sub ? <div className="top-bar-sub">{sub}</div> : null}
      </div>
      {children}
    </header>
  )
}
