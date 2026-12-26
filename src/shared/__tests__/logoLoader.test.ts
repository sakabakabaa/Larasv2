import assert from 'node:assert/strict';
import { test } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nProvider } from '../../i18n';
import { LogoLoader, type LogoLoaderProps } from '../../components/states/LogoLoader';

const html = (props: LogoLoaderProps) =>
  renderToStaticMarkup(
    React.createElement(I18nProvider, null, React.createElement(LogoLoader, { label: 'Memuat', ...props }))
  );

test('a page loader stays inside the content area, so the sidebar and top bar remain visible', () => {
  assert.doesNotMatch(html({}), /fixed inset-0/);
  assert.match(html({}), /min-h-\[50vh\]/);
});

test('only the app start loader covers the whole screen', () => {
  assert.match(html({ fullScreen: true }), /fixed inset-0/);
});

test('phones still get the page skeleton at once, without waiting for the delay', () => {
  assert.match(html({ skeleton: 'list' }), /laras-skel-bone/);
});
