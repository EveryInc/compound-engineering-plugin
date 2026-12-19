"""Parent-side delivery gate for structured local reviewers. No third-party dependencies."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys
import tempfile


SCHEMA = json.loads((Path(__file__).resolve().parents[1] / 'references/findings-schema.json').read_text(encoding='utf-8'))


def require(condition):
    if not condition:
        raise ValueError('invalid delivery')


def private_directory(directory):
    if not directory.is_absolute() or directory.is_symlink():
        raise PermissionError
    info = directory.stat()
    if not stat.S_ISDIR(info.st_mode) or not os.access(directory, os.W_OK):
        raise PermissionError
    if hasattr(os, 'getuid') and (info.st_uid != os.getuid() or info.st_mode & 0o077):
        raise PermissionError
    resolved = directory.resolve(strict=True)
    # Probe the destination, not the launching checkout. Git hooks may export
    # repository selectors or discovery ceilings that mask the real owner.
    env = {key: value for key, value in os.environ.items() if not key.startswith('GIT_')}
    env.update(LC_ALL='C', GIT_DISCOVERY_ACROSS_FILESYSTEM='1')
    probe = subprocess.run(['git', '-C', resolved, 'rev-parse', '--git-dir'],
                           env=env, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    outside = b'fatal: not a git repository (or any of the parent directories): .git'
    if probe.returncode != 128 or probe.stderr.strip() != outside:
        raise PermissionError
    return resolved


def unique_object(pairs):
    result = dict(pairs)
    require(len(result) == len(pairs))
    return result


def read_json(path, *, published=True):
    info = path.lstat()
    require(stat.S_ISREG(info.st_mode))
    if info.st_nlink != 1:
        # A crash after linking but before unlinking leaves exactly one local
        # staging twin. Verify both names instead of removing an unknown file.
        require(published and info.st_nlink == 2)
        prefix = '.publishing-' + path.name + '-'
        require(any(entry.name.startswith(prefix) and os.path.samestat(info, entry.lstat())
                    for entry in path.parent.iterdir()))
    return json.loads(path.read_text(encoding='utf-8'), object_pairs_hook=unique_object)


def check_run(directory, args):
    marker = directory / '.review-run'
    identity = [str(directory), args.scope_id]
    if args.retry:
        require(args.scope_id.strip() and read_json(marker) == identity)
        if any(entry.is_symlink() for entry in directory.iterdir()):
            raise PermissionError
    else:
        if any(directory.iterdir()):
            raise PermissionError
        publish(marker, json.dumps(identity).encode('ascii'))
    print(directory)


def validate(value, schema):
    # The subset used by findings-schema.json, plus exact keys and nonblank detail.
    kind = {str: 'string', int: 'integer', bool: 'boolean', list: 'array', dict: 'object', type(None): 'null'}.get(type(value))
    allowed = schema['type']
    require(kind in (allowed if isinstance(allowed, list) else [allowed]))
    if 'enum' in schema:
        require(value in schema['enum'])
    if kind == 'object':
        require(set(schema['required']) <= value.keys() <= schema['properties'].keys())
        for key, item in value.items():
            validate(item, schema['properties'][key])
    elif kind == 'array':
        require(len(value) >= schema.get('minItems', 0))
        for item in value:
            validate(item, schema['items'])
    elif kind == 'string':
        require(value.strip() and len(value) <= schema.get('maxLength', len(value)))
        value.encode('utf-8')
    elif kind == 'integer' and 'minimum' in schema:
        require(value >= schema['minimum'])


def compact(artifact):
    findings = []
    for finding in artifact['findings']:
        item = {k: v for k, v in finding.items() if k not in (
            'evidence', 'why_it_matters', 'validation_status', 'validation_reason', 'protected_subject')}
        if finding['confidence'] >= 75:
            item['first_evidence'] = finding['evidence'][0]
        findings.append(item)
    return dict(artifact, findings=findings)


def publish(path, data):
    # Link a finished private file into place without overwriting another result.
    tmp = tempfile.NamedTemporaryFile(dir=path.parent, prefix='.publishing-' + path.name + '-', delete=False)
    try:
        with tmp:
            tmp.write(data)
        os.link(tmp.name, path)
    finally:
        os.unlink(tmp.name)


def roster(value):
    names = value.split(',')
    require(len(names) == len(set(names)))
    for name in names:
        require(re.fullmatch('[a-z][a-z0-9-]*', name))
        persona = Path(__file__).resolve().parents[1] / 'references/personas' / (name + '-reviewer.md')
        require(persona.is_file())
    return sorted(names)


def fingerprint(directory, args):
    # Bind the same inputs across sessions, independently of argument ordering
    # and transport. Stage 1 excludes untracked paths from the reviewed patch.
    run = read_json(directory / '.review-run')
    require(isinstance(run, list) and len(run) == 2 and run[0] == str(directory))
    constraints = read_json(directory / 'review-constraints.json', published=False)
    require(isinstance(constraints, list) and all(isinstance(item, str) for item in constraints))
    for sha in (args.base, args.head):
        require(re.fullmatch(r'[0-9a-f]{40}(?:[0-9a-f]{24})?', sha))
    patch = directory / 'full.diff'
    require(stat.S_ISREG(patch.lstat().st_mode))
    repo = subprocess.check_output(['git', 'rev-parse', '--show-toplevel']).decode('utf-8', 'surrogateescape')
    identity = [run, repo, args.mode, args.base, args.head, hashlib.sha256(patch.read_bytes()).hexdigest(),
                sorted(constraints), roster(args.reviewers)]
    print(hashlib.sha256(json.dumps(identity, separators=(',', ':')).encode('ascii')).hexdigest())


def bind(directory, args):
    names = roster(args.reviewers)
    require(args.scope.strip())
    identity = [str(directory), args.scope, names]
    manifest = directory / '.review-scope'
    if args.retry is None:
        publish(manifest, json.dumps(identity).encode('ascii'))
    else:
        require(read_json(manifest) == identity)
        missing = roster(args.retry)
        reserved = {'adversarial'} if args.peer_active else set()
        retained = [name for name in names if (directory / (name + '.json')).exists()]
        require(reserved <= set(names) and reserved.isdisjoint(retained))
        require(set(missing) == set(names) - set(retained) - reserved)
        # Retry preparation runs after the previous batch has stopped. A missing
        # canonical file can still have its exclusive publication slot occupied.
        orphans = []
        for name in missing:
            binding = directory / ('.' + name + '.binding')
            try:
                receipt = read_json(binding)
            except FileNotFoundError:
                continue
            require(isinstance(receipt, list) and len(receipt) == 4)
            require(receipt[:3] == [str(directory), args.scope, name])
            require(isinstance(receipt[3], str) and re.fullmatch('[0-9a-f]{64}', receipt[3]))
            orphans.append(binding)
        for name in retained:
            collect(directory, argparse.Namespace(action='retain', reviewer=name, scope=args.scope))
        for binding in orphans:
            binding.unlink()


def collect(directory, args):
    reviewer = args.reviewer
    manifest = read_json(directory / '.review-scope')
    require(isinstance(manifest, list) and len(manifest) == 3 and isinstance(manifest[2], list))
    require(manifest[:2] == [str(directory), args.scope] and roster(reviewer) == [reviewer] and reviewer in manifest[2])
    canonical = directory / (reviewer + '.json')
    binding = directory / ('.' + reviewer + '.binding')
    if args.action == 'publish':
        require(re.fullmatch('[A-Za-z0-9_-]+', args.attempt))
        delivery = read_json(directory / ('.' + reviewer + '.' + args.attempt + '.json'), published=False)
        require(isinstance(delivery, dict) and set(delivery) == {'attempt', 'count', 'artifact', 'complete'})
        require(delivery['attempt'] == args.attempt and delivery['complete'] is True)
        artifact = delivery['artifact']
    else:
        artifact = read_json(canonical)
    validate(artifact, SCHEMA)
    require(artifact['reviewer'] == reviewer)
    data = json.dumps(artifact, sort_keys=True).encode('ascii')
    receipt = [str(directory), args.scope, reviewer, hashlib.sha256(data).hexdigest()]
    if args.action == 'publish':
        require(type(delivery['count']) is int and delivery['count'] == len(artifact['findings']))
        publish(binding, json.dumps(receipt).encode('ascii'))
        try:
            publish(canonical, data)
        except OSError:
            binding.unlink()
            raise
    else:
        require(read_json(binding) == receipt)
    print(json.dumps(compact(artifact), sort_keys=True))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('directory', type=Path)
    actions = parser.add_subparsers(dest='action', required=True)
    check = actions.add_parser('check')
    check.add_argument('--scope-id', default='')
    check.add_argument('--retry', action='store_true')
    choose = actions.add_parser('choose')
    choose.add_argument('mode', choices=['auto', 'inline', 'shared-file'])
    choose.add_argument('--writable', action='store_true')
    scope = actions.add_parser('fingerprint')
    scope.add_argument('mode', choices=['standalone', 'local-aligned', 'pr-remote', 'branch-remote'])
    scope.add_argument('base')
    scope.add_argument('head')
    scope.add_argument('reviewers')
    binding = actions.add_parser('bind')
    binding.add_argument('scope')
    binding.add_argument('reviewers')
    binding.add_argument('--retry')
    binding.add_argument('--peer-active', action='store_true')
    for name in ('publish', 'retain'):
        command = actions.add_parser(name)
        command.add_argument('reviewer')
        command.add_argument('scope')
        if name == 'publish':
            command.add_argument('attempt')
    args = parser.parse_args()
    try:
        directory = private_directory(args.directory)
    except (OSError, subprocess.CalledProcessError, RuntimeError):
        sys.exit('artifact_write_denied')
    try:
        if args.action == 'choose':
            print('shared-file' if args.writable and args.mode != 'inline' else 'inline')
        elif args.action == 'check':
            check_run(directory, args)
        elif args.action == 'fingerprint':
            fingerprint(directory, args)
        elif args.action == 'bind':
            bind(directory, args)
        else:
            collect(directory, args)
    except (ValueError, RecursionError, FileNotFoundError, subprocess.CalledProcessError):
        sys.exit('artifact_incomplete')
    except OSError:
        sys.exit('artifact_write_denied')


if __name__ == '__main__':
    main()
