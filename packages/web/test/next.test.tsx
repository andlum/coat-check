import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { PUBLIC_ACCOUNT_PATHS, PublicItem, PublicPage, PublicSection, PublicText, SupportContact } from '../src/next.js'

describe('PUBLIC_ACCOUNT_PATHS', () => {
  it('names the two pages a signed-out visitor must reach', () => {
    expect(PUBLIC_ACCOUNT_PATHS).toEqual(['/privacy', '/support'])
  })
})

describe('the public page parts', () => {
  it('render a whole page as plain structure, with no class attributes of their own', () => {
    const html = renderToStaticMarkup(
      <PublicPage title="Privacy" lead="What Example keeps.">
        <PublicSection title="What we keep">
          <PublicItem label="Email address">Used to sign you in.</PublicItem>
          <PublicText>Nothing is sold.</PublicText>
        </PublicSection>
        <PublicSection title="Contact">
          <SupportContact email="help@example.com" />
        </PublicSection>
      </PublicPage>,
    )

    expect(html).toBe(
      '<main><header><h1>Privacy</h1><p>What Example keeps.</p></header><div>' +
        '<section><h2>What we keep</h2><div><h3>Email address</h3>Used to sign you in.</div><p>Nothing is sold.</p></section>' +
        '<section><h2>Contact</h2><a href="mailto:help@example.com">help@example.com</a></section>' +
        '</div></main>',
    )
  })

  it('has one top heading, then sections, then items, in that order of rank', () => {
    const html = renderToStaticMarkup(
      <PublicPage title="Support" lead="How to reach us.">
        <PublicSection title="A">
          <PublicItem label="B">c</PublicItem>
        </PublicSection>
      </PublicPage>,
    )
    expect(html.match(/<h\d/g)).toEqual(['<h1', '<h2', '<h3'])
  })

  it('put each class name on its own element', () => {
    const html = renderToStaticMarkup(
      <PublicPage
        title="Privacy"
        lead="Lead"
        className="page"
        classes={{ header: 'header', title: 'title', lead: 'lead', body: 'body' }}
      >
        <PublicSection title="S" className="section" titleClassName="section-title">
          <PublicItem label="I" className="item" labelClassName="item-label">
            x
          </PublicItem>
          <PublicText className="text">t</PublicText>
          <SupportContact email="help@example.com" className="contact" />
        </PublicSection>
      </PublicPage>,
    )

    expect(html).toContain('<main class="page"><header class="header"><h1 class="title">Privacy</h1><p class="lead">Lead</p></header><div class="body">')
    expect(html).toContain('<section class="section"><h2 class="section-title">S</h2>')
    expect(html).toContain('<div class="item"><h3 class="item-label">I</h3>x</div>')
    expect(html).toContain('<p class="text">t</p>')
    expect(html).toContain('<a class="contact" href="mailto:help@example.com">help@example.com</a>')
  })

  it('takes rich content as the lead', () => {
    const html = renderToStaticMarkup(
      <PublicPage title="Privacy" lead={<em>Short and plain.</em>}>
        <PublicText>Body</PublicText>
      </PublicPage>,
    )
    expect(html).toContain('<p><em>Short and plain.</em></p>')
  })
})
