// Only on the start page, which is in English, and before anything is drawn: goes to the page in the person's own language.
// Browsers take it from the system, unless someone chose another one there. A choice made on the page comes first.
{
  const has = document.currentScript.dataset.languages.split(' ');
  let chosen;
  try {
    chosen = localStorage.getItem('language');
  } catch {
    // Without storage, the page follows the system each time.
  }
  const wanted = has.includes(chosen) ? chosen : navigator.languages.map((one) => one.split('-')[0].toLowerCase()).find((one) => has.includes(one));
  // Someone who comes from one of the other pages has just asked for English.
  const isFromHere = document.referrer.startsWith(`${location.origin}/`);
  if (wanted && wanted !== document.documentElement.lang && !isFromHere) location.replace(`${wanted}/${location.search}${location.hash}`);
}
