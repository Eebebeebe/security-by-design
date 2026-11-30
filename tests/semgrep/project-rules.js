// Fixtures für pizza-dom-xss-sink (Frontend, nur JavaScript). Siehe project-rules.ts.
/* eslint-disable */
'use strict';

const el = document.getElementById('products');
// ruleid: pizza-dom-xss-sink
el.innerHTML = location.hash;
// ruleid: pizza-dom-xss-sink
el.insertAdjacentHTML('beforeend', '<b>' + location.hash + '</b>');
// ruleid: pizza-dom-xss-sink
document.write(location.search);
// ok: pizza-dom-xss-sink
el.textContent = location.hash;
