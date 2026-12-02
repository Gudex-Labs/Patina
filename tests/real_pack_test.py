# SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
# SPDX-License-Identifier: MIT

import importlib.util, io, unittest, zipfile, hashlib
from pathlib import Path
spec=importlib.util.spec_from_file_location('downloader',Path(__file__).resolve().parents[1]/'scripts/download-real-materials.py')
d=importlib.util.module_from_spec(spec);spec.loader.exec_module(d)
class PackTest(unittest.TestCase):
    def test_exact_source_bytes_and_normal_convention(self):
        # Header-only test fixture; full image validation is done by the Node image worker at import.
        raw=io.BytesIO();source=b'\xff\xd8\xff'+b'TEST ONLY'*4
        with zipfile.ZipFile(raw,'w') as z:
            for name in ['Color','Roughness','NormalGL','Metalness','NormalDX']:
                z.writestr('Metal010_1K-JPG_'+name+'.jpg',source+name.encode())
            z.writestr('../not-extracted.txt','test')
        maps=d.extract_maps(raw.getvalue(),'Metal010')
        self.assertEqual(set(maps),{'baseColor','roughness','normal','metallic'})
        recipe=d.pack({'assetId':'Metal010'},'Steel & industrial metals',maps)
        self.assertEqual(recipe['version'],2)
        for ch,(_,data) in maps.items():
            self.assertEqual(recipe['material']['channels'][ch]['image'],hashlib.sha256(data).hexdigest())
        self.assertEqual(recipe['material']['channels']['baseColor']['colorSpace'],'srgb')
        self.assertEqual(recipe['material']['channels']['normal']['colorSpace'],'linear')
    def test_missing_map_rejected(self):
        raw=io.BytesIO()
        with zipfile.ZipFile(raw,'w') as z:z.writestr('Metal010_1K_Color.jpg',b'\xff\xd8\xff'+b'X'*32)
        with self.assertRaises(ValueError):d.extract_maps(raw.getvalue(),'Metal010')
    def test_metadata_download_selection(self):
        asset={'downloadFolders':{'default':{'downloadFiletypeCategories':{'zip':{'downloads':[{'attribute':'2K-JPG','downloadLink':'https://ambientcg.com/get?file=2K.zip'},{'attribute':'1K-JPG','downloadLink':'https://ambientcg.com/get?file=1K.zip'}]}}}}}
        self.assertEqual(d.choose_download(asset),'https://ambientcg.com/get?file=1K.zip')
        self.assertIsNone(d.map_name('Metal010_1K_NormalDX.jpg'))
if __name__=='__main__':unittest.main()
