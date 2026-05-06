export function formatTranscript({
  title,
  sourceUrl,
  bvid,
  cid,
  subtitles,
  comments = [],
  transcriptSource,
  createDate = formatDate(new Date()),
  updateDate = createDate,
}) {
  const resolvedTitle = title || bvid;
  const shouldRenderCid = String(cid ?? '') !== '' && String(cid) !== String(transcriptSource ?? '');
  const lines = [
    '---',
    `title: ${quoteYaml(resolvedTitle)}`,
    `source: ${quoteYaml(sourceUrl)}`,
    `bvid: ${quoteYaml(bvid)}`,
    ...(shouldRenderCid ? [`cid: ${quoteYaml(cid)}`] : []),
    ...(transcriptSource ? [`transcript_source: ${quoteYaml(transcriptSource)}`] : []),
    `create_date: ${quoteYaml(createDate)}`,
    `update_date: ${quoteYaml(updateDate)}`,
    '---',
    '',
    `# ${resolvedTitle}`,
    '',
    `Source: ${sourceUrl}`,
    `BVID: ${bvid}`,
    ...(shouldRenderCid ? [`CID: ${cid}`] : []),
    '',
    '## Dialogue Script',
    '',
    ...subtitles
      .toSorted((a, b) => Number(a.from) - Number(b.from))
      .map((item) => `[${formatTime(item.from)}] ${formatDialogueLine(item)}`),
    '',
  ];

  const selectedComments = comments.map((comment) => String(comment).trim()).filter(Boolean);
  if (selectedComments.length > 0) {
    lines.push('## Selected Comments', '', ...selectedComments.map((comment) => `- ${comment}`), '');
  }

  return lines.join('\n');
}

function quoteYaml(value) {
  return JSON.stringify(String(value ?? ''));
}

function formatDialogueLine(item) {
  const content = String(item.content || '').trim();
  const speaker = String(item.speaker ?? '').trim();
  return speaker ? `Speaker ${speaker}: ${content}` : content;
}

function formatTime(seconds) {
  const totalSeconds = Math.max(0, Math.floor(Number(seconds) || 0));
  const hh = Math.floor(totalSeconds / 3600);
  const mm = Math.floor((totalSeconds % 3600) / 60);
  const ss = totalSeconds % 60;
  return [hh, mm, ss].map((part) => String(part).padStart(2, '0')).join(':');
}

function formatDate(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return date.toISOString().slice(0, 10);
}
