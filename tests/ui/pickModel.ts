import { expect, type Page } from '@playwright/test'

export async function pickModel(page:Page,id:string,label='AI 模型'){
  const picker=page.getByRole('combobox',{name:label,exact:true})
  await picker.click()
  const menu=page.getByRole('listbox',{name:label,exact:true})
  await menu.locator('[role="option"][data-model="'+id+'"]').click()
  await expect(menu).toHaveCount(0)
  await expect(picker).toHaveAttribute('title',id||'跟随当前故事')
}
