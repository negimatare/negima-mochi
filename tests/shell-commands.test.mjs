// The shell reader that guard-git.mjs and guard-roles.mjs share: what it
// reports besides the words (guard-git's own tests cover the words).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ANSI, BOUNDARY, QUOTED, commandsOf, parseCommands } from '../plugins/mochi/scripts/shell-commands.mjs';

const only = (text) => {
  const { commands, problems } = parseCommands(text);
  assert.deepEqual(problems, [], text);
  assert.equal(commands.length, 1, text);
  return commands[0];
};

test('a redirection keeps its operator and target; a descriptor copy has none', () => {
  const ops = (text) => only(text).redirects.map(({ op, target, copy }) => [op, target?.value ?? null, copy]);
  assert.deepEqual(ops('cat a > out 2>&1'), [['>', 'out', false], ['2>&1', null, true]]);
  for (const [text, op] of [['x <> f', '<>'], ['x >| f', '>|'], ['x &> f', '&>'], ['x &>> f', '&>>'], ['x >&f', '>&'], ['x >> f', '>>'], ['x 2> f', '2>']])
    assert.deepEqual(ops(text), [[op, 'f', false]], text);
  assert.deepEqual(ops('x >&-'), [['>&-', null, true]], 'closing a descriptor');
  assert.deepEqual(ops('x < in'), [['<', 'in', false]]);
  assert.deepEqual(only('cat a > out').words.map(({ value }) => value), ['cat', 'a'], 'the target is not a word');
});

test('a process substitution leaves its redirection without a target', () => {
  const { commands } = parseCommands('cat <(git diff)');
  assert.deepEqual(commands[0].redirects, [{ op: '<', target: null, copy: false }]);
  assert.deepEqual(commands[1].words.map(({ value }) => value), ['git', 'diff']);
});

test('a heredoc says whether its delimiter is quoted, and keeps its body', () => {
  const quoted = only("cat > r.json <<'JSON'\n{\"a\": \"$(x)\"}\nJSON");
  assert.deepEqual(quoted.heredocs.map(({ delimiter, quoted: q, body }) => [delimiter, q, body]), [['JSON', true, '{"a": "$(x)"}']]);
  for (const text of ['cat <<"E"\nx\nE', 'cat <<\\E\nx\nE', "cat <<E'F'\nx\nEF"]) assert.equal(only(text).heredocs[0].quoted, true, text);
  assert.equal(only('cat <<E\n$(rm x)\nE').heredocs[0].quoted, false);
  assert.deepEqual(parseCommands('cat <<E\nno end').problems, ['a heredoc is not closed']);
});

test('a word keeps how the shell would expand it', () => {
  const shapes = (text) => only(text).words.map(({ shape }) => shape);
  assert.deepEqual(shapes("find . -name '*.ts'"), ['find', '.', '-name', `${BOUNDARY}${QUOTED.repeat(4)}${BOUNDARY}`]);
  assert.deepEqual(shapes('cat "$TMPDIR/a*"'), ['cat', `${BOUNDARY}$TMPDIR/a${QUOTED}${BOUNDARY}`], 'in double quotes $ expands, a glob does not');
  assert.deepEqual(shapes('cat \\$HOME'), ['cat', `${QUOTED}HOME`], 'an escaped $ is literal');
  assert.deepEqual(shapes('find /x {-delete,-print}'), ['find', '/x', '{-delete,-print}']);
  assert.deepEqual(shapes('echo $TMP""DIR'), ['echo', `$TMP${BOUNDARY}${BOUNDARY}DIR`], 'an empty quote splits a name');
  assert.ok(shapes("find /x $'\\x2ddelete'")[2].includes(ANSI), "a $'...' string is marked");
  assert.deepEqual(shapes('cat $(x) `y`'), ['cat', '$(x)', '`y`']);
  assert.deepEqual(only("findings-fil\\e.mjs --b''y us''er").words.map(({ value }) => value), ['findings-file.mjs', '--by', 'user'], 'quotes and backslashes go from the value');
});

test('the word after <<< is marked', () => {
  assert.deepEqual(only('cat <<< x y').words.map(({ value, hereString }) => [value, hereString]), [['cat', false], ['x', true], ['y', false]]);
});

test('an open quote or substitution is a problem', () => {
  assert.deepEqual(parseCommands("cat 'a").problems, ['a quote is not closed']);
  assert.deepEqual(parseCommands('cat "a').problems, ['a quote is not closed']);
  assert.deepEqual(parseCommands('cat $(a').problems, ['a substitution is not closed']);
  assert.deepEqual(parseCommands('cat a').problems, []);
});

test('commandsOf gives the words only, as guard-git reads them', () => {
  assert.deepEqual(commandsOf("git commit -m 'a; git push' && git push 2>&1 > log"), [['git', 'commit', '-m', 'a; git push'], ['git', 'push']]);
});
