# SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
# SPDX-License-Identifier: MIT

"""Isolate each ES module for the sandboxed Chromium harness (no HTTP server required)."""
import re,json,base64
from pathlib import Path

def bundle(root):
    modules={}; pieces=[]
    def visit(path):
        path=path.resolve()
        if path in modules:return modules[path]
        src=path.read_text(); ident='mod'+str(len(modules));modules[path]=ident
        imports=[]
        def imp(m):
            spec=m.group(1).strip();dep=visit(path.parent/m.group(2));imports.append('const '+spec+'='+dep+';');return ''
        src=re.sub(r'^import\s+(\{[^}]+\})\s+from\s+[\'\"]([^\'\"]+)[\'\"];\s*',imp,src,flags=re.M)
        names=re.findall(r'\bexport\s+(?:async\s+)?(?:const|let|function\s*\*?|class)\s*(\w+)',src)
        src=re.sub(r'\bexport\s+','',src)
        pieces.append('const '+ident+'=await (async()=>{'+''.join(imports)+src+'\nreturn {'+','.join(names)+'};})();')
        return ident
    visit(root/'desktop/renderer/app.mjs')
    icon=base64.b64encode((root/'assets/brand/patina-32.png').read_bytes()).decode()
    return '\n'.join(pieces).replace('../../assets/brand/patina-32.png','data:image/png;base64,'+icon)
