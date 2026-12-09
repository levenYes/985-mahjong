module.exports = {
  openChoice(card, submit) {
    if (this.choiceAction || this.winPrompt) return
    const id = (this.choiceSequence || 0) + 1
    this.choiceSequence = id
    this.choiceAction = submit
    this.setData({choiceCard:{...card,id}})
  },
  closeChoice() {
    if (!this.choiceAction) return
    this.choiceAction = null
    this.setData({choiceCard:null})
  },
  submitChoice(e) {
    const {id,value} = e.currentTarget.dataset
    const card = this.data.choiceCard
    if (!this.choiceAction || card?.id !== id) return
    if (card.options && !card.options.some(option => option.value === value)) return
    const submit = this.choiceAction
    this.closeChoice()
    return submit(value)
  },
  noop() {},
}
