/**
 * Copyright (c) 2025 Bytedance, Inc. and its affiliates.
 * SPDX-License-Identifier: Apache-2.0
 */
import { ComputerUseUserData } from '@ui-tars/shared/types';
import appIconDataUri from '@resources/icon.png?inline';

function replaceStringWithFirstAppearance(
  str: string,
  target: string,
  replacement: string,
) {
  const index = str.indexOf(target);
  return str.slice(0, index) + replacement + str.slice(index + target.length);
}

function withAppFavicon(html: string): string {
  if (!html) return html;

  // Remove any existing favicon declarations first (template may come from remote).
  const withoutExisting = html.replace(
    /<link\b[^>]*\brel=(?:"|')?(?:shortcut\s+icon|icon|alternate\s+icon)(?:"|')?[^>]*>/gi,
    '',
  );

  const iconLink = `<link rel="icon" type="image/png" href="${appIconDataUri}">`;

  // Insert right after the opening <head> tag if it exists.
  if (/<head\b[^>]*>/i.test(withoutExisting)) {
    return withoutExisting.replace(/<head\b[^>]*>/i, (m) => `${m}\n  ${iconLink}`);
  }

  // Fallback: put it at the beginning.
  return `${iconLink}\n${withoutExisting}`;
}

function withAppTitle(html: string, titleText: string): string {
  if (!html) return html;
  const safeTitle = String(titleText || '').trim() || 'Magent Visualizer';
  const titleTag = `<title>${safeTitle}</title>`;

  if (/<title\b[^>]*>[\s\S]*?<\/title>/i.test(html)) {
    return html.replace(/<title\b[^>]*>[\s\S]*?<\/title>/i, titleTag);
  }

  if (/<head\b[^>]*>/i.test(html)) {
    return html.replace(/<head\b[^>]*>/i, (m) => `${m}\n  ${titleTag}`);
  }

  return `${titleTag}\n${html}`;
}

export function reportHTMLContent(
  tpl: string,
  dumpData: ComputerUseUserData[],
): string {
  let reportContent = '';
  console.log('dumpData', Array.isArray(dumpData));
  if (
    (Array.isArray(dumpData) && dumpData.length === 0) ||
    typeof dumpData === 'undefined'
  ) {
    reportContent = replaceStringWithFirstAppearance(
      tpl,
      '{{dump}}',
      `<script type="ui_tars_web_dump" type="application/json"></script>`,
    );
  } else if (typeof dumpData === 'string') {
    reportContent = replaceStringWithFirstAppearance(
      tpl,
      '{{dump}}',
      `<script type="ui_tars_web_dump" type="application/json">${dumpData}</script>`,
    );
  } else {
    const dumps = dumpData.map((data) => {
      return `<script type="ui_tars_web_dump" type="application/json">${JSON.stringify(data)}\n</script>`;
    });
    reportContent = replaceStringWithFirstAppearance(
      tpl,
      '{{dump}}',
      dumps.join('\n'),
    );
  }

  const branded = withAppFavicon(withAppTitle(reportContent, 'Magent Visualizer'));
  return branded;
}
