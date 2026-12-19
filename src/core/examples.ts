import { createStory, loreEntry, newCategory } from './story'
import type { Preferences, Preset, Story } from './types'

export const covers=[
  {id:'train',label:'海上列车'}, {id:'tower',label:'云上钟楼'}, {id:'rain',label:'雨巷书店'},
]
export const coverUrl = (value:string) => covers.some(c=>c.id===value)?'./covers/'+value+'.webp':
  /^data:image\/(?:jpeg|webp|png);base64,/.test(value)?value:''
export function examples(prefs?:Preferences,presets?:Preset[]):Story[] {
  const train=createStory('开往春天的末班车',`最后一班电车驶出隧道时，海面上浮着一弯很薄的月亮。
车厢里只剩下我和一个抱着纸箱的姑娘。每逢列车转弯，她就把箱子往怀里收一收。箱底洇出一小片水渍，沿着她裙子的褶子慢慢往下淌。
“你也是去小岬的吗？”她忽然问。
我点点头。从这里望过去，已经能看见外婆家亮着灯的小窗了。隔着一道海湾，那扇窗只有一粒米那么大。
“那就好。”她松了口气，把纸箱搁在我们之间的空座位上，“我还以为今年只有我一个人记得路。”
箱子里传来一声汽笛。
我低下头。透过两片没合拢的瓦楞纸，我看见了一列小小的电车。它正沿着一座石桥，缓缓驶过一片深蓝色的海。`,prefs,presets)
  train.cover='train'
  train.description='一趟只在春分夜里停靠小岬的电车，和一位带着一片海上车的旅客。'
  train.settings.memory='每年春分的夜里，跨海电车会多停一站。只有记得小岬的人，才能看见那座早已沉入海底的小镇。'
  train.settings.note='用第一人称叙述。让奇异的事物自然地出现在日常细节里，暂时不要揭开纸箱的来历。'
  train.settings.genre='奇幻，日常'
  const place=newCategory('地点'),person=newCategory('人物')
  train.settings.lorebook={categories:[place,person],entries:[
    {...loreEntry('小岬','小岬是海湾尽头的小镇。镇上每户人家都在临海的窗台上点一盏灯，为回家的人引路。',['小岬','海湾']),category:place.id},
    {...loreEntry('抱纸箱的姑娘','姑娘名叫青禾，常坐末班车，知道怎样通过一件小物品找到失落的地方。她总把话说到一半。',['姑娘','青禾']),category:person.id},
  ]}
  const tower=createStory('云海之上的钟楼',`你醒在钟楼的顶层，头顶那口大钟刚刚敲完第十三下。
往日这个时候，云海里早该冒出送牛奶的帆船了。今天却只有一扇孤零零的木门漂在窗外，铜把手上系着你的围巾。
口袋里的怀表开始倒着走。离昨天还有七分钟。
楼梯间响起脚步声，有人在下面喊你的名字。`,prefs,presets)
  tower.cover='tower'
  tower.description='在倒流的七分钟里，选择你的下一步。'
  tower.settings.mode='adventure'
  tower.settings.memory='你是云海城最年轻的守钟人。城中有一条禁令，钟响十三下之后，谁也不能叫出自己的名字。'
  tower.settings.note='第二人称，描写玩家行动带来的变化，让玩家自己做决定。'
  tower.settings.lorebook.entries=[loreEntry('怀表','这枚黄铜怀表曾属于上一个守钟人。按下表冠可以暂停一次倒流。',['怀表','表冠'])]
  const rain=createStory('雨夜旧书店',`那把红伞在店门口放了九年。
第一年，林岚给它贴了一张失物招领。第三年，她搬店，顺手把伞也带走了。后来街坊渐渐习惯拿它指路，告诉来买书的人，顺着石阶往下走，看见一把红伞就到了。
直到今晚，一个浑身湿透的男人走进店里，递给她一张九年前的收据。
“我来取书。”他说。
收据上盖着她父亲的印章。书名那一栏写着林岚的出生年月日。`,prefs,presets)
  rain.cover='rain'
  rain.description='书店里有一本书，从来没有上过书架。'
  rain.settings.memory='林岚在父亲失踪后接手旧书店。店里每本书都有收据存根，唯独九年前的那个雨夜缺了一页。'
  rain.settings.lorebook.entries=[loreEntry('红伞','一把有九根伞骨的红布长伞，伞柄里藏着一个能旋开的黄铜暗格。',['红伞','伞柄'])]
  return [train,tower,rain]
}
