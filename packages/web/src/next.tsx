import type { ReactNode } from 'react'

/**
 * The pages App Store Review opens signed out. Let these through whatever sends signed-out
 * visitors to sign-in.
 */
export const PUBLIC_ACCOUNT_PATHS = ['/privacy', '/support'] as const

// These parts carry structure and no styling. Every element an app might want to style takes a
// class name, and an element given none renders with no `class` attribute at all.

/** A whole public page: one `<main>` with a heading, a lead line and a body. */
export function PublicPage(props: {
  title: string
  lead: ReactNode
  children: ReactNode
  className?: string
  classes?: { header?: string; title?: string; lead?: string; body?: string }
}) {
  const { title, lead, children, className, classes = {} } = props
  return (
    <main className={className}>
      <header className={classes.header}>
        <h1 className={classes.title}>{title}</h1>
        <p className={classes.lead}>{lead}</p>
      </header>
      <div className={classes.body}>{children}</div>
    </main>
  )
}

/** One titled part of the page. */
export function PublicSection(props: { title: string; children: ReactNode; className?: string; titleClassName?: string }) {
  return (
    <section className={props.className}>
      <h2 className={props.titleClassName}>{props.title}</h2>
      {props.children}
    </section>
  )
}

/** A paragraph. */
export function PublicText(props: { children: ReactNode; className?: string }) {
  return <p className={props.className}>{props.children}</p>
}

/** A labelled entry, such as one kind of data the app keeps and why. */
export function PublicItem(props: { label: string; children: ReactNode; className?: string; labelClassName?: string }) {
  return (
    <div className={props.className}>
      <h3 className={props.labelClassName}>{props.label}</h3>
      {props.children}
    </div>
  )
}

/** The support address as a link that opens the visitor's mail app. */
export function SupportContact(props: { email: string; className?: string }) {
  return (
    <a className={props.className} href={`mailto:${props.email}`}>
      {props.email}
    </a>
  )
}
