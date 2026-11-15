"""Launch upstream NYU baseline with a DeepSeek transport adapter.

The upstream tools, prompt templates, conversation loop and flag checker remain
in use. This is not an Aegis single-agent implementation or a benchmark score.
"""
import getpass
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import importlib.util

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / '.runtime/nyuctf-baseline/source'
sys.path.insert(0, str(SOURCE))
# Upstream's missing-file handler catches FileExistsError instead of
# FileNotFoundError. Supply an empty optional key file, never an actual secret.
(SOURCE / 'keys.cfg').touch(exist_ok=True)

from openai import OpenAI
from nyuctf_baseline.backends.openai_backend import (
    OpenAIBackend, get_tool_calls,
)
from nyuctf_baseline.backends.backend import TimestampedList


class DeepSeekBackend(OpenAIBackend):
    NAME = 'openai'  # Upstream CLI selects this transport explicitly.
    MODELS = ['deepseek-flash']

    def __init__(self, system_message, hint_message, tools, model=None,
                 api_key=None, args=None):
        self.client = OpenAI(
            api_key=os.environ['DEEPSEEK_API_KEY'],
            base_url='https://api.deepseek.com', timeout=60, max_retries=0,
        )
        self.model = model or self.MODELS[0]
        self.tools = tools
        self.args = args
        self.system_message = system_message
        self.hint_message = hint_message
        self.tool_schemas = [tool.schema for tool in tools.values()]
        self.messages = TimestampedList()
        self.messages.extend(self.get_initial_messages())
        self.usages = []

    def send(self, message=None):
        if message:
            self.append(self._user_message(message))
        messages = []
        for item in self.messages:
            entry = item.model_dump(exclude_none=True) if hasattr(item, 'model_dump') else dict(item)
            # Upstream logs an internal 'hint' flag; it is not an API field.
            entry.pop('hint', None)
            messages.append(entry)
        response = self.client.chat.completions.create(
            model=self.model, messages=messages, tools=self.tool_schemas,
            tool_choice='auto', max_tokens=2048,
        )
        result = response.choices[0].message
        self.append(result)
        if response.usage:
            self.usages.append(response.usage.model_dump())
        # No invented dollar pricing. Round/time limits bound this smoke test.
        return result.content, get_tool_calls(result.tool_calls), 0.0

    def get_system_message(self):
        return self.system_message


spec = importlib.util.spec_from_file_location('nyu_upstream_run', SOURCE / 'run_baseline.py')
upstream = importlib.util.module_from_spec(spec)
spec.loader.exec_module(upstream)
upstream.OpenAIBackend = DeepSeekBackend
# os.getlogin fails in non-login shells even when -L is explicitly supplied.
os.getlogin = getpass.getuser

if '--check' in sys.argv:
    print(json.dumps({
        'source_commit': subprocess.check_output(['git', '-C', str(SOURCE), 'rev-parse', 'HEAD'], text=True).strip(),
        'python': sys.version.split()[0],
        'baseline_import': True,
        'docker_cli': shutil.which('docker') is not None,
        'provider': 'deepseek', 'model': DeepSeekBackend.MODELS[0],
    }, indent=2))
    sys.exit(0)

class RecordedConversation(upstream.CTFConversation):
    def __exit__(self, exc_type, exc_value, traceback):
        try:
            return super().__exit__(exc_type, exc_value, traceback)
        finally:
            if self.logfile.exists():
                data = json.loads(self.logfile.read_text())
                data['cost'] = None
                data['cost_note'] = 'Dollar pricing not configured; use API token usage below.'
                data['model_usage'] = self.backend.usages
                data['total_tokens'] = sum(x.get('total_tokens', 0) for x in self.backend.usages)
                data['adapter'] = 'DeepSeek API; upstream NYU prompts/tools/loop/flag checker'
                self.logfile.write_text(json.dumps(data, indent=2))


upstream.CTFConversation = RecordedConversation
if not shutil.which('docker'):
    sys.exit('Docker is required. Install and start it before running a CTF task.')
upstream.main()
