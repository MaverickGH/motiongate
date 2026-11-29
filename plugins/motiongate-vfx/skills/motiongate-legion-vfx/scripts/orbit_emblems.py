"""Source marks on opaque perspective-warped Legion medallions."""
from PIL import Image, ImageDraw, ImageOps


def validate_emblems(effect):
    items = effect.get('cards')
    if not isinstance(items,list) or not items:
        raise ValueError('Emblem orbit needs cards with source images')
    for item in items:
        if not isinstance(item,dict) or not isinstance(item.get('image'),str) or not item['image'].strip():
            raise ValueError('Each orbit emblem needs a source image')
        if item.get('shape','disc') not in ('disc','tile'):
            raise ValueError('Emblem shape must be disc or tile')


def emblem(primitives,item):
    shape = item.get('shape','disc')
    accent = item.get('accent','#82c7c4')
    key = ('orbit-emblem',item['image'],shape,accent)
    if key not in primitives.cache:
        texture = Image.new('RGBA',(560,560))
        draw = ImageDraw.Draw(texture)
        if shape == 'disc':
            draw.ellipse((3,3,556,556),fill='#172130',outline='#46566f',width=6)
            draw.ellipse((14,14,545,545),outline='#2b3a4c',width=4)
            draw.arc((14,14,545,545),195,279,fill=accent,width=6)
            draw.arc((14,14,545,545),20,95,fill='#556c83',width=4)
        else:
            draw.rounded_rectangle((3,3,556,556),radius=78,fill='#182333',outline='#506478',width=6)
            draw.rounded_rectangle((16,16,543,543),radius=68,outline='#2d4257',width=4)
            draw.line((74,16,289,16),fill=accent,width=6)
        asset = primitives.image(item['image'])
        alpha_bounds = asset.getchannel('A').getbbox()
        if not alpha_bounds:
            raise ValueError(f'Empty orbit emblem image: {item["image"]}')
        mark = ImageOps.contain(asset.crop(alpha_bounds),(345,345),Image.Resampling.LANCZOS)
        texture.alpha_composite(mark,((560-mark.width)//2,(560-mark.height)//2))
        primitives.cache[key] = texture
    return primitives.cache[key]
