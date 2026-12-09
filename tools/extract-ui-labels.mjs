// Extract likely editor menu / button labels from the reflection string dump.
// A label is a sentence-case string containing a space, starting with a known
// editor verb, and short enough to fit a menu item.
import { readFileSync, writeFileSync } from 'node:fs';

const src = readFileSync('C:/Users/rafal/AppData/Local/Temp/opencode/smack-strings.txt', 'utf8').split('\n');
const verbs =
  /^(Add|Delete|Remove|Set|Toggle|Apply|Copy|Paste|Bake|Export|Import|Update|Restore|Revert|Show|Hide|Reset|Select|Deselect|Save|Load|Move|Clear|Flip|Create|Duplicate|Rename|Lock|Unlock|Enable|Disable|Open|Close|Enter|Exit|Mirror|Center|Scale|Rotate|Draw|Erase|Fill|Paint|Adjust|Convert|Generate|Refresh|Rebuild|Regenerate|Accept|Cancel|Confirm|Snap|Bind|Unbind|Reparent|Insert|Sort|Trim|Crop|Fit|Focus|Play|Stop|Pause|Record|Preview|Validate|New|Edit|View|Revert)\b/;

const out = new Set();
for (const line of src) {
  if (line.length < 8 || line.length > 80) continue;
  if (!/ /.test(line)) continue;
  if (!verbs.test(line)) continue;
  if (/[<>{}\\]/.test(line)) continue;
  if (/^(Add|Remove|Set|Get|Find|Is|Has)[A-Z]/.test(line)) continue; // function names
  if (/%[ds]|\bError\b|failed|Failed|invalid|Invalid/.test(line)) continue;
  // PNG chunk warnings and HTTP headers leak into the verb filter; drop them.
  if (/(chunk|HTTP|header|Header|MIME|multipart|Content-|Accept-|Server:|Range:)/.test(line)) continue;
  if (/^(Duplicate|Create GEngine)\b/.test(line) && /chunk|GEngine/.test(line)) continue;
  // Non-editor strings that pass the verb filter (OpenSSL, cURL, engine AI).
  if (
    /^(Accept timeout|Accept:|Enter PEM|Load certs|Load file into cache|Load pre-init|Load up the ENGINE|Remove From CRL|Rotate to face BB|Set CSP|Set default focus|Set key lookup|Set Tag Cooldown|Show Release Notes|Lock Strength|Move in X Direction|Move in Y Direction)/.test(
      line,
    )
  )
    continue;
  out.add(line);
}

const list = [...out].sort((a, b) => a.localeCompare(b));
writeFileSync('docs/features/ui-labels.txt', list.join('\n') + '\n');
console.log(`wrote ${list.length} candidate editor labels to docs/features/ui-labels.txt`);
for (const l of list.slice(0, 60)) console.log(l);
