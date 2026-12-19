import { KAYRA, vocabulary } from './modelInfo'

export type ModuleChoice=[string,string]
const base:ModuleChoice=['vanilla','默认 · 无模块']
const adventure:ModuleChoice=['theme_textadventure','文字冒险']
const instruct:ModuleChoice=['special_instruct','指令 · Instruct']
const prose:ModuleChoice=['special_proseaugmenter','强化描写 · Prose Augmenter']
const christmas:ModuleChoice=['theme_christmas','圣诞主题']
const authors={
  algernonblackwood:'阿尔杰农·布莱克伍德', arthurconandoyle:'阿瑟·柯南·道尔', edgarallanpoe:'埃德加·爱伦·坡',
  hplovecraft:'H. P. 洛夫克拉夫特', shridanlefanu:'谢里丹·勒法努', janeausten:'简·奥斯汀',
  julesverne:'儒勒·凡尔纳', williamshakespeare:'威廉·莎士比亚',
}
const themes={
  '19thcenturyromance':'十九世纪浪漫小说', actionarcheology:'考古冒险', ai:'人工智能', ancientchina:'古代中国',
  ancientgreek:'古希腊', india:'印度', animalfiction:'动物小说', anthropomorphicanimals:'拟人动物', childrens:'儿童文学',
  christmas:'圣诞节', comedicfantasy:'奇幻喜剧', contemporary:'当代生活', cyberpunk:'赛博朋克', darkfantasy:'黑暗奇幻',
  dragons:'龙', egypt:'古埃及', feudaljapan:'日本幕府时代', gaming:'游戏', generalfantasy:'奇幻', goldenagescifi:'黄金时代科幻',
  hardsf:'硬科幻', history:'历史', horror:'恐怖', huntergatherer:'狩猎采集', litrpg:'游戏化小说', magicacademy:'魔法学院',
  libraries:'图书馆', lightnovels:'轻小说', mars:'火星', medieval:'中世纪', militaryscifi:'军事科幻', music:'音乐', mystery:'推理',
  nature:'自然', naval:'海军', noir:'黑色小说', philosophy:'哲学', pirates:'海盗', poeticfantasy:'诗意奇幻', postapocalyptic:'末日之后',
  rats:'鼠群', romanempire:'罗马帝国', sciencefantasy:'科学奇幻', spaceopera:'太空歌剧', superheroes:'超级英雄',
  airships:'飞艇', travel:'旅行', urbanfantasy:'都市奇幻', valentines:'情人节', vikings:'维京人', weirdwest:'诡异西部',
  westernromance:'西部爱情', romanceofthreekingdoms:'三国演义',
}
const inspirations={
  crabsnailandmonkey:'螃蟹、蜗牛与猴子', mercantilewolfgirlromance:'商人与狼少女', nervegear:'虚拟实境',
  thronewars:'王位纷争', witchatlevelcap:'满级魔女',
}
const choices=(prefix:string,label:string,items:Record<string,string>)=>
  Object.entries(items).map(([key,text]):ModuleChoice=>[prefix+'_'+key,label+' · '+text])
const classic:ModuleChoice[]=[
  base,['general_crossgenre','通用 · 跨类型'],prose,adventure,
  ...choices('style','风格',authors),...choices('theme','主题',themes),...choices('inspiration','灵感',inspirations),
]
const unsupportedInKrake=new Set([
  'special_proseaugmenter','style_janeausten','style_williamshakespeare','theme_ancientchina','theme_ancientgreek','theme_india',
  'theme_anthropomorphicanimals','theme_contemporary','theme_gaming','theme_goldenagescifi','theme_hardsf','theme_lightnovels',
  'theme_music','theme_nature','theme_noir','theme_weirdwest',
])
export function moduleChoices(model:string):ModuleChoice[]{
  const kind=vocabulary(model)
  if(kind==='gpt2')return classic
  if(kind==='pile')return classic.filter(([id])=>!unsupportedInKrake.has(id))
  if(model===KAYRA)return [base,instruct,prose,adventure,christmas]
  if(kind==='clio'||kind==='nerd')return [base,instruct,prose,adventure]
  return [base]
}
