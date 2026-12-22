import type { ArtName } from '@/components/art'

/** A drawing guessed from the words people use for such expenses. */
const WORDS: [RegExp, ArtName][] = [
	[/טיול|חופש|אילת|טיס|מטוס|מלון|צימר|לינה|דירה בחו|airbnb/i, 'plane'],
	[/דלק|מונית|רכב|אוטו|חני|רכבת|אוטובוס/, 'car'],
	[/קפה|מאפה|גלידה/, 'cup'],
	[/סופר|מכולת|שוק|קניות|מנגל|בשר/, 'cart'],
	[/מסעד|ארוח|אוכל|פיצה|סושי|המבורגר|בירה|בר /, 'food'],
	[/שכר דירה|שכירות|ארנונה|ועד/, 'home'],
	[/חשמל|מים|גז/, 'bolt'],
	[/אינטרנט|סלולר/, 'wifi'],
	[/מתנ|יום הולדת/, 'gift'],
]
export const artFor = (name: string, other: ArtName = 'box'): ArtName =>
	WORDS.find(([words]) => words.test(name))?.[1] ?? other
